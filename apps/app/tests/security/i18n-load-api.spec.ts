import { expect, test } from '@playwright/test'

/**
 * `/api/i18n/load` (apps/app/src/pages/api/i18n/load.ts) - the edge route the browser's i18next backend calls
 * to fetch Crowdin-backed translations. Unauthenticated by design (translations are public content).
 *
 * Regression coverage for a hardening fix: the Crowdin OTA manifest-timestamp call used to run
 * unconditionally for every request, before checking whether any requested language even needed it - English
 * is intentionally skipped and served from static files regardless, but a slow/erroring Crowdin call still
 * 500'd the whole response, English namespaces included. Reordering that check doesn't change this route's
 * observable shape for a real request (still 200, same body shape) - these are a basic sanity check of the
 * still-intact happy paths, not a way to force the Crowdin call itself to fail from a black-box test.
 */

test('a malformed query returns 400 with Cache-Control: no-store', async ({ request }) => {
	const response = await request.get('/api/i18n/load')
	expect(response.status()).toBe(400)
	expect(response.headers()['cache-control']).toBe('no-store')
})

test('an English-only request succeeds without needing Crowdin reachability', async ({ request }) => {
	const response = await request.get('/api/i18n/load?lng=en&ns=gov-dist')
	expect(response.status()).toBe(200)
	const body = await response.json()
	// English is intentionally never populated by this endpoint - it's served from the static
	// `/locales/en/*.json` files instead (see next-i18next.config.mjs) - so an empty body is correct,
	// not a sign the request silently failed.
	expect(body).toEqual({})
})

test('a non-English request that fails upstream still returns Cache-Control: no-store', async ({
	request,
}) => {
	// Not a mock: against the local dev Crowdin distribution, a non-English file request genuinely fails
	// ("File /content/main/es/common.json does not exists in manifest content") - a real, naturally
	// occurring upstream failure, unrelated to this fix, that happens to be the ideal real-world case for
	// the other hardening change (no-store on every error response, not just the 400 branch). If this
	// distribution ever gains real non-English content, this starts asserting on a 200 instead - at that
	// point, assert `no-store` is absent instead of present, rather than deleting the coverage.
	const response = await request.get('/api/i18n/load?lng=es&ns=common')
	if (response.status() === 200) {
		test.skip(true, 'Non-English Crowdin content is now available in this environment - revisit this test.')
		return
	}
	expect(response.status()).toBe(500)
	expect(response.headers()['cache-control']).toBe('no-store')
})
