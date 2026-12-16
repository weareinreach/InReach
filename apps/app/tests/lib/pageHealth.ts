import { test as base, expect, type Page } from '@playwright/test'

import { idPrefix } from '@weareinreach/db/lib/idGen'

/**
 * A raw internal id (`osvc_01GVH3...`, `gdst_01GW2H...`, ...) rendered as visible page text. This app's id
 * convention (table-prefix + canonical ULID, see packages/db/lib/idGen.ts) is unambiguous - no legitimate
 * copy ever looks like this - so this needs no per-test setup or allowlist to be safe to run on every page,
 * unlike a general "looks like a slug" heuristic (too many false positives: URLs, version numbers, CSS
 * classes). This prefix list is derived from `idPrefix`, so it can't drift from the schema.
 */
const rawIdPattern = new RegExp(`\\b(?:${Object.values(idPrefix).join('|')})_[0-9A-HJKMNP-TV-Z]{26}\\b`)

/** Generic tokens that are never correct, intentional, user-facing text in this app. */
const brokenValuePattern = /\b(?:undefined|null|NaN|\[object Object\])\b/

/**
 * The exact structured message `missingKeyReporter` (apps/app/next-i18next.config.mjs) emits once i18next has
 * settled on a namespace and a key still can't resolve - the real failure signature of the `gov-dist`
 * raw-slug incident. Matching on the console event itself, rather than re-guessing at rendered text for
 * anything "key-shaped," reuses that fix's own detection instead of duplicating it with a noisier heuristic.
 */
const missingKeyLogPrefix = '[i18n] key unresolved after namespace load settled'

/**
 * `test`/`expect` wired with an automatic page-health check, run after every test that used `page`: fails the
 * test if a raw internal id leaked into visible text, a generic broken-value token
 * (`undefined`/`null`/`NaN`/`[object Object]`) is visible, or the missing-translation-key reporter fired
 * during the test. None of this requires the test to know what the _correct_ value was - only that these
 * specific shapes of wrong are never correct, on any page, for any component. It is a blanket safety net, not
 * a substitute for asserting the actual expected value on the handful of flows that matter enough for someone
 * to have looked at by hand.
 *
 * Opt out per-test with `test.info().annotations.push({ type: 'skip-page-health' })` for the rare page that
 * legitimately shows a raw id (an admin "copy id" debug view, for instance).
 */
export const test = base.extend<{ page: Page }>({
	// `runWithPage`, not Playwright's conventional `use` - react-hooks' rules-of-hooks rule treats any
	// `use*`-named function call as a hook call by naming convention alone; this fixture callback isn't one.
	page: async ({ page }, runWithPage, testInfo) => {
		const consoleIssues: string[] = []
		page.on('console', (msg) => {
			if (msg.type() === 'error' && msg.text().includes(missingKeyLogPrefix)) {
				consoleIssues.push(msg.text())
			}
		})

		await runWithPage(page)

		if (testInfo.status !== 'passed') return
		if (testInfo.annotations.some((a) => a.type === 'skip-page-health')) return
		if (page.isClosed()) return

		if (consoleIssues.length) {
			throw new Error(`i18n missing-key reporter fired during this test:\n${consoleIssues.join('\n')}`)
		}

		const bodyText = await page
			.locator('body')
			.innerText()
			.catch(() => '')
		const rawId = bodyText.match(rawIdPattern)?.[0]
		if (rawId) {
			throw new Error(
				`Raw internal id rendered as visible text: "${rawId}" - likely a lookup that failed and fell ` +
					'back to showing its id instead of a resolved label.'
			)
		}
		const brokenValue = bodyText.match(brokenValuePattern)?.[0]
		if (brokenValue) {
			throw new Error(`Broken-looking value rendered as visible text: "${brokenValue}".`)
		}
	},
})

export { expect }
