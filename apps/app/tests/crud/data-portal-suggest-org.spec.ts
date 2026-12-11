import { expect, test } from '@playwright/test'
import dotenv from 'dotenv'
import dotenvExpand from 'dotenv-expand'

import path from 'node:path'

/**
 * Real browser coverage for `organization.createNewSuggestion` (one of the handlers fixed in 69c7b4c24 - a
 * Crowdin hiccup used to abort org creation outright), via the public /suggest page. No fixture is needed
 * beyond cleanup - this flow creates a brand-new org from nothing, which is the point.
 *
 * Address autocomplete (Google Places-backed) is deliberately not exercised - `orgAddress` is optional/
 * partial in SuggestionSchema, and the form's `submitDisabled` gating only requires countryId/orgName/
 * orgSlug/orgWebsite plus the duplicate-match check settling, so a complete submission never needs it.
 */

let orgName: string
let prisma: typeof import('@weareinreach/db').prisma

test.beforeAll(async () => {
	dotenvExpand.expand(dotenv.config({ path: path.resolve(__dirname, '../../../../.env'), override: true }))
	const dbModule = (await import('@weareinreach/db')) as unknown as {
		default: typeof import('@weareinreach/db')
	}
	;({ prisma } = dbModule.default)
})

test.afterAll(async () => {
	const org = await prisma.organization.findFirst({ where: { name: orgName }, select: { id: true } })
	if (org) {
		// `createNewSuggestion` also creates a `Suggestion` row pointing at the org, with no cascading
		// delete - must go first or the FK constraint blocks removing the org.
		await prisma.suggestion.deleteMany({ where: { organizationId: org.id } })
		await prisma.organization.delete({ where: { id: org.id } })
	}
})

test.describe('Suggest a new organization (public form)', () => {
	test('submitting with a unique name/website creates the org and shows the thank-you confirmation', async ({
		page,
	}) => {
		orgName = `E2E Suggested Org ${Date.now()}`
		const orgWebsite = `https://e2e-suggest-${Date.now()}.org`

		await page.goto('/suggest')
		await page.getByRole('radio', { name: 'United States' }).check()
		await page.getByRole('textbox', { name: 'Organization name' }).fill(orgName)
		await page.getByRole('textbox', { name: 'Organization website' }).fill(orgWebsite)

		const submitButton = page.getByRole('button', { name: 'Submit for review' })
		await expect(submitButton).toBeEnabled({ timeout: 15000 })
		await submitButton.click()

		await expect(page.getByText(`Thank you for submitting ${orgName}!`)).toBeVisible({ timeout: 15000 })

		const created = await prisma.organization.findFirst({ where: { name: orgName }, select: { id: true } })
		expect(created).not.toBeNull()
	})
})
