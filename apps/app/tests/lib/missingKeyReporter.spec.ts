import i18next from 'i18next'

import { test } from '@playwright/test'

import { missingKeyReporter } from '../../next-i18next.config.mjs'

/**
 * Regression coverage for `missingKeyReporter` itself (next-i18next.config.mjs), run as plain Node logic - no
 * `page` fixture needed. Exists because the reporter has already shipped one real bug: an early version
 * false-positived on a pluralized key during dev-mode's HMR reload cycle, confirmed via live testing to never
 * occur in a production build. The fix added a synchronous re-check before reporting; these three cases pin
 * that fix down so a future edit can't silently regress it.
 */

const makeInstance = async (opts: {
	/** Simulates the real browser backend: resolves after `delayMs` with `data`. */
	data: Record<string, unknown>
	delayMs?: number
}) => {
	const backend = {
		type: 'backend' as const,
		init() {
			/* no-op */
		},
		read(_lng: string, _ns: string, callback: (err: unknown, data: unknown) => void) {
			setTimeout(() => callback(null, opts.data), opts.delayMs ?? 0)
		},
	}

	const instance = i18next.createInstance()
	const initPromise = instance.use(backend as never).init({
		lng: 'en',
		fallbackLng: 'en',
		ns: ['common'],
		defaultNS: 'common',
		saveMissing: true,
		initImmediate: true,
	} as never)
	missingKeyReporter.init(instance as never)
	return { instance, initPromise }
}

test('reports a key that is genuinely missing once the namespace has settled (the gov-dist bug shape)', async () => {
	const captured: unknown[] = []
	const originalError = console.error
	console.error = (...args: unknown[]) => captured.push(args)

	const { instance, initPromise } = await makeInstance({ data: {}, delayMs: 30 })
	await initPromise
	await new Promise((r) => setTimeout(r, 10))
	instance.t('some-key-that-does-not-exist')
	await new Promise((r) => setTimeout(r, 5))

	console.error = originalError
	if (captured.length !== 1) {
		throw new Error(`expected exactly 1 report for a genuine miss, got ${captured.length}`)
	}
})

test('does not report while the namespace is still loading, even if the first lookup misses', async () => {
	const captured: unknown[] = []
	const originalError = console.error
	console.error = (...args: unknown[]) => captured.push(args)

	const { instance } = await makeInstance({ data: { key: 'value' }, delayMs: 30 })
	// Called before the 30ms backend delay resolves - must not report, since the namespace hasn't
	// settled yet (this is the exact false-positive class the gov-dist fix itself depends on avoiding).
	instance.t('key')
	await new Promise((r) => setTimeout(r, 5))

	console.error = originalError
	if (captured.length !== 0) {
		throw new Error(`expected no report while still loading, got ${captured.length}`)
	}
})

test('does not report a pluralized key whose plural forms are genuinely present', async () => {
	const captured: unknown[] = []
	const originalError = console.error
	console.error = (...args: unknown[]) => captured.push(args)

	const { instance, initPromise } = await makeInstance({
		data: { review_one: 'Review', review_other: 'Reviews' },
		delayMs: 10,
	})
	await initPromise
	await new Promise((r) => setTimeout(r, 10))
	const result = instance.t('review', { count: 2 })

	console.error = originalError
	if (result !== 'Reviews') {
		throw new Error(`expected pluralized lookup to resolve to "Reviews", got "${String(result)}"`)
	}
	if (captured.length !== 0) {
		throw new Error(
			`expected no false-positive report for a genuinely-present pluralized key, got ${captured.length}`
		)
	}
})
