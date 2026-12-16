import { expect, test } from './pageHealth'

/**
 * Regression coverage for pageHealth.ts's own fixture logic - not the app. Verified by hand during
 * development (sabotage-and-restore against real test cases, both directions); this pins the same contract
 * down permanently rather than leaving it only ad hoc: a page whose own assertions pass can still be failed
 * by the fixture's teardown check, and a genuinely clean page passes through untouched. (A sibling check,
 * `expectNoLeakedIdentifiers` in packages/ui/test/test-utils.tsx, did ship a real bug the first time - it
 * scanned `container` instead of `baseElement` and missed anything Mantine portals to `document.body` - see
 * that file's own test for the regression case this exact mistake would catch.)
 */

// `test.fail()`: these two are SUPPOSED to fail - that's the behavior under test. Playwright reports an
// expected failure as an overall pass, and - critically - reports an *unexpected pass* as a failure, so
// if the fixture ever regresses and stops catching these, this file goes red rather than silently
// stopping to prove anything.
test.fail(
	'fails a test whose own assertions passed, if a broken-value token is visible anywhere on the page',
	async ({ page }) => {
		await page.goto('about:blank')
		await page.setContent('<body>undefined</body>')
		await expect(page.locator('body')).toContainText('undefined')
	}
)

test.fail('fails a test if a raw internal id leaks into visible text', async ({ page }) => {
	await page.goto('about:blank')
	await page.setContent('<body>osvc_01GVH3VEVPF1KEKBTRVTV70WGV</body>')
})

test('passes a page with no broken-render signatures', async ({ page }) => {
	await page.goto('about:blank')
	await page.setContent('<body>All good here</body>')
})
