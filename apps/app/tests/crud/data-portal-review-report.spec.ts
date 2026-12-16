import { expect, test } from '@playwright/test'
import dotenv from 'dotenv'
import dotenvExpand from 'dotenv-expand'

import path from 'node:path'

/**
 * Real browser coverage for the Review and Report submission modals (commits fa9307896/05fb2d120), which
 * previously had unit/API coverage only. Both modals render on the plain public org page (Toolbar.tsx), so no
 * edit-mode fixture is needed beyond a published org.
 *
 * Covers the SUCCESS path end-to-end for both. Failure-visibility (the actual bug fixed in fa9307896 -
 * UserReviewSubmit had zero error handling before it) is NOT re-verified here: forcing a genuine server-side
 * failure through a live browser isn't practical for a deterministic, repeatable local test (it would mean
 * deliberately breaking the server mid-test). That assertion is already covered directly, with a mocked
 * `onError`, by UserReviewSubmit.test.tsx and ReportSubmit.test.tsx (both updated in 05fb2d120). This test
 * instead confirms the surrounding, unit-test-unreachable contract: the real modal opens, the real form
 * accepts input, and the real mutation reaches the server and returns a visible success state.
 */

let orgId: string
let orgSlug: string
let prisma: typeof import('@weareinreach/db').prisma
let generateId: typeof import('@weareinreach/db').generateId

test.beforeAll(async () => {
	dotenvExpand.expand(dotenv.config({ path: path.resolve(__dirname, '../../../../.env'), override: true }))
	const dbModule = (await import('@weareinreach/db')) as unknown as {
		default: typeof import('@weareinreach/db')
	}
	;({ prisma, generateId } = dbModule.default)

	const source = await prisma.source.findFirstOrThrow({ select: { id: true } })
	orgId = generateId('organization')
	orgSlug = `e2e-review-report-org-${orgId.slice(-10).toLowerCase()}`
	await prisma.organization.create({
		data: {
			id: orgId,
			name: 'E2E Review/Report Test Org',
			slug: orgSlug,
			sourceId: source.id,
			published: true,
		},
	})
})

test.afterAll(async () => {
	await prisma.orgReview.deleteMany({ where: { organizationId: orgId } })
	await prisma.report.deleteMany({ where: { organizationId: orgId } })
	await prisma.organization.deleteMany({ where: { id: orgId } })
})

test.describe('Review submission', () => {
	test('submitting a rating and review text succeeds and is persisted', async ({ page }) => {
		await page.goto(`/org/${orgSlug}`)
		// Two "Review" buttons render (desktop/mobile toolbar variants) - `.first()` picks the visible one.
		await page
			.getByRole('button', { name: /^review$/i })
			.first()
			.click()

		const dialog = page.getByRole('dialog', { name: 'Close' })
		await dialog.getByLabel('Review this resource').fill('E2E review: great help, would recommend')
		// Mantine's Rating commits the value via the <label> wrapping each star's radio input, not the
		// input's own change event - clicking the input directly never updates the value (documented in
		// UserReviewSubmit.test.tsx from the same gap found there).
		const stars = dialog.getByRole('radio')
		const lastStarId = await stars.last().getAttribute('id')
		await page.locator(`label[for="${lastStarId}"]`).click()

		await dialog.getByRole('button', { name: /submit review/i }).click()
		await expect(dialog).not.toBeVisible({ timeout: 15000 })

		const review = await prisma.orgReview.findFirst({
			where: { organizationId: orgId },
			select: { rating: true, reviewText: true },
		})
		expect(review?.rating).toBe(5)
		expect(review?.reviewText).toBe('E2E review: great help, would recommend')
	})
})

test.describe('Report submission', () => {
	test('submitting a report with no additional note succeeds and shows the thank-you confirmation', async ({
		page,
	}) => {
		await page.goto(`/org/${orgSlug}`)
		await page.getByRole('button', { name: /^report$/i }).click()

		const dialog = page.getByRole('dialog', { name: 'Close' })
		await dialog.getByRole('radio', { name: 'This organization is closed or inactive' }).check()
		await dialog.getByRole('button', { name: /^save$/i }).click()

		await expect(dialog.getByText('Thank you for helping us make InReach better for everyone!')).toBeVisible({
			timeout: 15000,
		})

		const report = await prisma.report.findFirst({
			where: { organizationId: orgId },
			select: { issueType: true },
		})
		expect(report?.issueType).toBe('CLOSED_INACTIVE')
	})
})
