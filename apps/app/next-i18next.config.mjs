/* eslint-disable node/no-process-env */
// @ts-check
import LanguageDetector from 'i18next-browser-languagedetector'
import ChainedBackend from 'i18next-chained-backend'
import HttpBackend from 'i18next-http-backend'
import intervalPlural from 'i18next-intervalplural-postprocessor'
// import LocalStorageBackend from 'i18next-localstorage-backend'
import MultiBackend from 'i18next-multiload-backend-adapter'
import compact from 'just-compact'

import path from 'path'

// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { namespaces } from '@weareinreach/db/generated/i18nNamespaceList.mjs'
import { localeList } from '@weareinreach/db/generated/locales.mjs'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore

const isBrowser = typeof window !== 'undefined'
const isDev = process.env.NODE_ENV !== 'production' && !process.env.CI
const isVerbose = !!process.env.NEXT_VERBOSE
// const Keys = z.record(z.string())

/**
 * Gets full path based on environment
 *
 * @param {string} path
 * @returns Full URL or relative path
 */
const getUrl = (path) => {
	if (typeof path !== 'string') throw new Error('Path must be a string')
	const parsedPath = path.startsWith('/') ? path : `/${path}`
	if (typeof window !== 'undefined') return parsedPath // browser should use relative url
	if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}${parsedPath}` // SSR should use vercel url
	return `http://localhost:${process.env.PORT ?? 3000}${parsedPath}` // dev SSR should use localhost
}

const apiPath = '/api/i18n/load?lng={{lng}}&ns={{ns}}'

const backendConfig = {
	CrowdinOTA: {
		backend: HttpBackend,
		// debounceInterval: 200,
		backendOption: {
			loadPath: getUrl(apiPath),
			allowMultiLoading: true,
		},
	},
	// Plain HttpBackend, not MultiBackend-wrapped. i18next-multiload-backend-adapter batches any
	// namespace reads that land within its debounce window (default 50ms) into one readMulti() call,
	// and i18next-http-backend joins them into one URL with '+'. The `request` override below treats
	// any joined URL as an unservable combined namespace (correct for a genuinely fake one, like a
	// per-organization namespace with no static file) and resolves it to an empty success - but that
	// takes down any REAL namespace that happened to batch alongside it too (e.g. a per-org namespace
	// and `gov-dist` both becoming due within the same 50ms on a cold page load). Because this is the
	// last backend in the chain, ChainedBackend's `handleEmptyResourcesAsFailed` guard against
	// accepting an empty response only applies to non-last backends, so that empty result is accepted
	// as final, permanently "successfully loaded" data - no error, no retry, stuck until a full reload
	// gets luckier batching. Not wrapping this backend in MultiBackend removes the batching (and so the
	// '+'-join) entirely: every namespace always gets its own clean, unbatched request. (CrowdinOTA
	// keeps its MultiBackend wrapper - batching there is a real win, since it's cutting round trips to
	// an actual external network dependency rather than to same-origin static files.)
	LocalHTTP: {
		loadPath: getUrl('/locales/{{lng}}/{{ns}}.json'),
		/** @type {import('i18next-http-backend').HttpBackendOptions['request']} */
		request: (_options, url, _payload, callback) => {
			const requestedNs =
				url
					.split('/')
					.pop()
					?.replace(/\.json$/, '') ?? ''
			const isSingleKnownNamespace =
				!requestedNs.includes('+') && /** @type {readonly string[]} */ (namespaces).includes(requestedNs)
			if (!isSingleKnownNamespace) {
				callback(null, { status: 200, data: {} })
				return
			}
			fetch(url)
				.then((response) => response.text().then((data) => callback(null, { status: response.status, data })))
				.catch((err) => callback(err, null))
		},
	},
}

const CrowdinOTA = new MultiBackend(null, backendConfig.CrowdinOTA)
const LocalHTTP = new HttpBackend(null, backendConfig.LocalHTTP)

// i18next 26 removed the `interpolation.format` callback option - custom formats (like `{{value,
// lowercase}}`) are now registered via `services.formatter.add()` on the live instance instead. A
// `type: '3rdParty'` plugin's `init(i18next)` hook is the way next-i18next's `use` array exposes
// that instance uniformly for both the browser and server instance-creation paths.
/** @type {import('i18next').ThirdPartyModule} */
const lowercaseFormatter = {
	type: '3rdParty',
	init: (i18nextInstance) => {
		i18nextInstance.services.formatter?.add('lowercase', (value) =>
			typeof value === 'string' ? value.toLowerCase() : value
		)
	},
}

// Fires once i18next has settled (not "still loading" - see `hasLoadedNamespace`) on a key it still
// can't resolve: a genuinely missing translation, or the failure signature of the `gov-dist` raw-slug
// bug (an empty `{}` resource silently accepted as a successful load, with no thrown error anywhere to
// catch). That bug sat undetected on staging until someone happened to look at the right page - this
// turns every real user's render into a check, for any namespace, not just the one this incident
// happened to hit. `console.error` is deliberate, not a placeholder: Sentry's `captureConsoleIntegration`
// (instrumentation-client.ts) already forwards console.error in the browser, and stays silent locally/in
// CI since `Sentry.init` there is `enabled: isVercel` only - so this needs no direct Sentry dependency in
// a config file shared with the server/edge runtime.
/** @type {import('i18next').ThirdPartyModule} */
const missingKeyReporter = {
	type: '3rdParty',
	init: (i18nextInstance) => {
		i18nextInstance.options.missingKeyHandler = (lngs, ns, key, _defaultValue, _isUpdate, opt) => {
			const lng = Array.isArray(lngs) ? lngs[0] : lngs
			if (!lng || !i18nextInstance.hasLoadedNamespace(ns, { lng })) return
			// Confirmed via live testing: dev-mode's `reloadOnPrerender`/HMR reload cycle can transiently
			// clear and refill an already-loaded namespace between `resolve()`'s lookup and this handler
			// running - for a pluralized key (`t(key, {count})`), that race can land in the gap and report
			// a key that was, and immediately still is, correctly present (confirmed clean across repeated
			// production-build checks on the same page/key). A synchronous re-lookup with the original
			// call's own options (so a pluralized lookup re-checks its plural form, not the bare key) is
			// enough to tell a genuine miss from that reload race, without special-casing dev vs prod.
			if (i18nextInstance.exists(key, /** @type {any} */ ({ ...opt, ns, lng }))) return
			console.error('[i18n] key unresolved after namespace load settled', { lng, ns, key })
		}
	},
}

const plugins = () => {
	/** @type {any[]} */
	const pluginsToUse = [intervalPlural, LanguageDetector, lowercaseFormatter]
	if (isBrowser) {
		pluginsToUse.push(ChainedBackend, missingKeyReporter)
	}
	if (process.env.NODE_ENV === 'development') {
		if (isBrowser) {
			import('i18next-hmr/plugin').then(({ HMRPlugin }) =>
				pluginsToUse.push(new HMRPlugin({ webpack: { client: true } }))
			)
		} else {
			import('i18next-hmr/plugin').then(({ HMRPlugin }) =>
				pluginsToUse.push(new HMRPlugin({ webpack: { server: true } }))
			)
		}
	}

	return compact(pluginsToUse)
}

/** @type {import('next-i18next/pages').UserConfig} */
const config = {
	i18n: {
		defaultLocale: 'en',
		locales: localeList,
	},
	defaultNS: 'common',
	localePath: path.resolve('./public/locales'),
	fallbackLng: 'en',
	reloadOnPrerender: isDev,
	debug: isDev && isBrowser && isVerbose,
	partialBundledLanguages: true,
	nonExplicitSupportedLngs: true,
	cleanCode: true,
	// Browser-only: without a configured `backend`, SSR never calls out to load namespaces live (see
	// `backend: isBrowser ? ... : undefined` below), so there's nothing for missingKeyReporter to catch
	// server-side - and leaving it off there avoids `store.addResource`-ing fallback values into the SSR
	// instance for keys that are just normally still in flight.
	saveMissing: isBrowser,
	react: {
		useSuspense: false,
		// 	bindI18nStore: 'added loaded',
		// 	bindI18n: 'languageChanged loaded',
	},

	backend: isBrowser
		? {
				backendOptions: [backendConfig.CrowdinOTA, backendConfig.LocalHTTP],
				backends: [CrowdinOTA, LocalHTTP],
			}
		: undefined,
	serializeConfig: false,
	use: plugins(),
	maxParallelReads: 20,
	joinArrays: '',
	interpolation: {
		skipOnVariables: false,
		alwaysFormat: true,
	},
}
export default config
// Exported for apps/app/tests/lib/missingKeyReporter.spec.ts - a permanent regression test for the
// reporter's own logic (see that file for why: it has already had one real false-positive bug).
export { missingKeyReporter }
