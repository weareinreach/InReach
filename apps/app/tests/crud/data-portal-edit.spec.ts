import { expect, test } from '@playwright/test'
import dotenv from 'dotenv'
import dotenvExpand from 'dotenv-expand'

import path from 'node:path'

/**
 * Real browser, real authenticated session (the `crud` project's test account, which now has
 * `dataPortalManager` granted locally), real staff edit-mode flows. Builds its own throwaway org/location
 * fixtures via Prisma directly rather than depending on any pre-existing seed data staying in place.
 *
 * Covers two bugs fixed this session that unit/component tests alone can't confirm actually work end-to-end
 * through the real UI: orgWebsite saves silently failing (fixed in mutation.upsert.handler.ts's Crowdin-sync
 * guard), and OrgLocation accessibility edits permanently bricking a location's future saves (fixed in
 * location/mutation.update.schema.ts).
 */

let orgId: string
let orgSlug: string
let locationId: string
let prisma: typeof import('@weareinreach/db').prisma
let generateId: typeof import('@weareinreach/db').generateId

test.beforeAll(async () => {
	// `.env` isn't loaded by Playwright's own process the way it is inside `next dev` - needed here since
	// this file imports `@weareinreach/db` directly to build/tear down its own fixtures. Deferred to this
	// hook (rather than a top-level await) since this project's test files load as CJS. `override: true`
	// is required - `apps/app/.env` has its own placeholder `DB_DIRECT_URL` that gets loaded first, and
	// dotenv doesn't replace an already-set var by default. `dotenv-expand` is required too - the root
	// `.env`'s `DB_DIRECT_URL=$DATABASE_URL` is shell-style interpolation dotenv alone doesn't resolve.
	dotenvExpand.expand(dotenv.config({ path: path.resolve(__dirname, '../../../../.env'), override: true }))
	// This loader exposes @weareinreach/db's named exports only under `.default`, unlike vitest's
	// loader (where `const { prisma } = await import('@weareinreach/db')` works directly) - a CJS/ESM
	// interop difference specific to how Playwright's test transform resolves this package.
	const dbModule = (await import('@weareinreach/db')) as unknown as {
		default: typeof import('@weareinreach/db')
	}
	;({ prisma, generateId } = dbModule.default)

	const source = await prisma.source.findFirstOrThrow({ select: { id: true } })
	const country = await prisma.country.findFirstOrThrow({ select: { id: true } })

	orgId = generateId('organization')
	orgSlug = `e2e-test-org-${orgId.slice(-10).toLowerCase()}`
	await prisma.organization.create({
		data: { id: orgId, name: 'E2E Test Org', slug: orgSlug, sourceId: source.id, published: true },
	})

	locationId = generateId('orgLocation')
	await prisma.orgLocation.create({
		data: {
			id: locationId,
			name: 'E2E Test Location',
			city: 'Testville',
			country: { connect: { id: country.id } },
			addressVisibility: 'FULL',
			organization: { connect: { id: orgId } },
		},
	})
})

test.afterAll(async () => {
	await prisma.orgLocation.deleteMany({ where: { id: locationId } })
	await prisma.organization.deleteMany({ where: { id: orgId } })
})

test.describe('Contact Info - Website save (org edit page)', () => {
	test('creating a new website persists it without a refresh, and reopening shows the saved value', async ({
		page,
	}) => {
		await page.goto(`/org/${orgSlug}/edit`)
		// Websites is first in ContactInfo's default section order, but LocationCard's own "Create new
		// Location" trigger renders earlier on the page and also matches a loose /create new/i search -
		// an exact match on "Create new" (no "Location" suffix) is Websites' own trigger specifically.
		await page.getByText('Create new', { exact: true }).first().click()

		const urlField = page.getByRole('textbox', { name: /website url/i })
		const testUrl = `https://e2e-${Date.now()}.example.org`
		await urlField.fill(testUrl)
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()

		// Contract 1: the list reflects the new website without a refresh.
		await expect(page.getByText(testUrl.replace('https://', ''))).toBeVisible()

		// Contract 2: reopening it shows what was actually saved, not blank/default fields.
		await page.getByText(testUrl.replace('https://', '')).click()
		await expect(page.getByRole('textbox', { name: /website url/i })).toHaveValue(testUrl)
	})
})

test.describe('Contact Info - Email save (org edit page)', () => {
	test('creating a new email persists it without a refresh, and reopening shows the saved value', async ({
		page,
	}) => {
		await page.goto(`/org/${orgSlug}/edit`)
		// ContactInfo's default section order is website, phone, email, socialMedia - each section always
		// renders exactly one "Create new" trigger regardless of how many items it already has, so this
		// index is stable. Email is the 3rd section (index 2).
		await page.getByText('Create new', { exact: true }).nth(2).click()

		const testEmail = `e2e-${Date.now()}@example.org`
		await page.getByRole('dialog').getByRole('textbox', { name: /email/i }).fill(testEmail)
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()

		await expect(page.getByText(testEmail)).toBeVisible()

		await page.getByText(testEmail).click()
		await expect(page.getByRole('dialog').getByRole('textbox', { name: /email/i })).toHaveValue(testEmail)
	})
})

test.describe('Contact Info - Phone save (org edit page)', () => {
	test('creating a new phone persists it without a refresh, and reopening shows the saved value', async ({
		page,
	}) => {
		await page.goto(`/org/${orgSlug}/edit`)
		await page.getByText('Create new', { exact: true }).nth(1).click()

		const dialog = page.getByRole('dialog')
		const testNumber = '2025550179'
		await dialog.getByRole('textbox', { name: /phone number/i }).fill(testNumber)

		// A phone type is required to save (mutation.upsert.schema.ts) - this Combobox needs typing then
		// picking the matching option, not just a direct value set (see PhoneDrawer's own test suite).
		const typeInput = dialog.getByLabel('Type', { exact: false })
		await typeInput.fill('Fax')
		await page.getByText('Fax', { exact: true }).click()

		await dialog.getByRole('button', { name: /^save$/i }).click()

		// PhoneNumberEntry displays the national-formatted value, not the raw digits typed in.
		const formatted = '(202) 555-0179'
		await expect(page.getByText(formatted)).toBeVisible()

		await page.getByText(formatted).click()
		await expect(page.getByRole('dialog').getByRole('textbox', { name: /phone number/i })).toHaveValue(
			formatted
		)
	})
})

test.describe('Contact Info - Social Media save (org edit page)', () => {
	test('creating a new social media link persists it without a refresh, and reopening shows the saved value', async ({
		page,
	}) => {
		await page.goto(`/org/${orgSlug}/edit`)
		await page.getByText('Create new', { exact: true }).nth(3).click()

		const dialog = page.getByRole('dialog')
		await dialog.getByRole('combobox', { name: /^service$/i }).click()
		await page.getByRole('option').first().click()

		const testUsername = `e2e-${Date.now()}`
		await dialog.getByRole('textbox', { name: /website url/i }).fill(`https://example.org/${testUsername}`)
		await dialog.getByRole('textbox', { name: /username/i }).fill(testUsername)
		await dialog.getByRole('button', { name: /^save$/i }).click()

		// SocialMedia's list item displays the username wrapped in parens, not the raw field value.
		const displayedUsername = `(${testUsername})`
		await expect(page.getByText(displayedUsername)).toBeVisible()

		await page.getByText(displayedUsername).click()
		await expect(page.getByRole('dialog').getByRole('textbox', { name: /username/i })).toHaveValue(
			testUsername
		)
	})
})

// Every Contact Info save test above creates its item from the ORG edit page. These three create from the
// LOCATION edit page instead - a genuinely different code path per drawer (EmailDrawer passes
// `linkLocationId`, PhoneDrawer passes `orgLocationId` on create, SocialMediaDrawer sets `orgLocationOnly`
// directly in its createNew reset), each of which the corresponding handler uses to force `locationOnly`/
// `orgLocationOnly: true` and create the location join row server-side - confirmed by reading each handler,
// not assumed from the drawer's own form defaults alone.
//
// Unlike the org edit page above, this page's ContactInfo section renders low enough to sit under the
// fixed-to-viewport cookie-consent banner - the same overlap class as #2068/#2071 - so each "Create new"
// trigger needs this dismissed first or the click just times out waiting for it to become visible/stable.
const dismissCookieBanner = async (page: import('@playwright/test').Page) => {
	const cookieBanner = page.getByText('We use necessary cookies to make our site work')
	if (await cookieBanner.isVisible().catch(() => false)) {
		await page.getByRole('button', { name: 'Accept', exact: true }).click()
		await expect(cookieBanner).not.toBeVisible()
	}
}

// On the location page, each section's trigger is "Link or create new..." (a Menu, not a direct drawer
// open) - opening it offers any linkable org-level item plus a "Create new" menu item at the bottom, which
// is what actually opens the (hidden) create-new drawer trigger. Confirmed via a throwaway debug spec: only
// the clicked section's own "Create new" menuitem is ever in the DOM at a time, so no further scoping is
// needed once the right trigger is opened.
const openCreateNewFromLocation = async (page: import('@playwright/test').Page, sectionIndex: number) => {
	await page.getByText('Link or create new...', { exact: true }).nth(sectionIndex).click()
	await page.getByRole('menuitem', { name: 'Create new' }).click()
}

test.describe('Contact Info - Email save (org location edit page)', () => {
	test('creating a new email from a location persists it as location-scoped', async ({ page }) => {
		await page.goto(`/org/${orgSlug}/${locationId}/edit`)
		await dismissCookieBanner(page)
		await openCreateNewFromLocation(page, 2)

		const testEmail = `e2e-location-${Date.now()}@example.org`
		await page.getByRole('dialog').getByRole('textbox', { name: /email/i }).fill(testEmail)
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()

		await expect(page.getByText(testEmail)).toBeVisible()

		const saved = await prisma.orgEmail.findFirstOrThrow({
			where: { email: testEmail },
			select: { id: true, locationOnly: true },
		})
		expect(saved.locationOnly).toBe(true)
		const link = await prisma.orgLocationEmail.findUnique({
			where: { orgEmailId_orgLocationId: { orgEmailId: saved.id, orgLocationId: locationId } },
		})
		expect(link).not.toBeNull()

		await prisma.orgEmail.deleteMany({ where: { id: saved.id } })
	})
})

test.describe('Contact Info - Phone save (org location edit page)', () => {
	test('creating a new phone from a location persists it as location-scoped', async ({ page }) => {
		await page.goto(`/org/${orgSlug}/${locationId}/edit`)
		await dismissCookieBanner(page)
		await openCreateNewFromLocation(page, 1)

		const dialog = page.getByRole('dialog')
		const testNumber = '2025550188'
		await dialog.getByRole('textbox', { name: /phone number/i }).fill(testNumber)
		const typeInput = dialog.getByLabel('Type', { exact: false })
		await typeInput.fill('Fax')
		// Not a plain `getByText('Fax')` (what the org-page phone test above uses) - by the time this test
		// runs, the org-page test has already created a Fax-typed phone on this same shared org, and its
		// "Link or create new..." menu item (role=menuitem) also contains the literal text "Fax" alongside
		// the real combobox option (role=option) this needs to pick.
		await page.getByRole('option', { name: 'Fax', exact: true }).click()
		await dialog.getByRole('button', { name: /^save$/i }).click()

		const formatted = '(202) 555-0188'
		await expect(page.getByText(formatted)).toBeVisible()

		// Scoped to this test's own org - a fixed test phone number can otherwise match a same-numbered
		// leftover from an earlier, interrupted run of this same test under a different org fixture.
		const saved = await prisma.orgPhone.findFirstOrThrow({
			where: { number: '+12025550188', organization: { is: { organizationId: orgId } } },
			select: { id: true, locationOnly: true },
		})
		expect(saved.locationOnly).toBe(true)
		const link = await prisma.orgLocationPhone.findUnique({
			where: { orgLocationId_phoneId: { phoneId: saved.id, orgLocationId: locationId } },
		})
		expect(link).not.toBeNull()

		await prisma.orgPhone.deleteMany({ where: { id: saved.id } })
	})
})

test.describe('Contact Info - Social Media save (org location edit page)', () => {
	test('creating a new social media link from a location persists it as location-scoped', async ({
		page,
	}) => {
		await page.goto(`/org/${orgSlug}/${locationId}/edit`)
		await dismissCookieBanner(page)
		await openCreateNewFromLocation(page, 3)

		const dialog = page.getByRole('dialog')
		await dialog.getByRole('combobox', { name: /^service$/i }).click()
		await page.getByRole('option').first().click()

		const testUsername = `e2e-location-${Date.now()}`
		await dialog.getByRole('textbox', { name: /website url/i }).fill(`https://example.org/${testUsername}`)
		await dialog.getByRole('textbox', { name: /username/i }).fill(testUsername)
		await dialog.getByRole('button', { name: /^save$/i }).click()

		const displayedUsername = `(${testUsername})`
		await expect(page.getByText(displayedUsername)).toBeVisible()

		const saved = await prisma.orgSocialMedia.findFirstOrThrow({
			where: { username: testUsername },
			select: { id: true, orgLocationOnly: true },
		})
		expect(saved.orgLocationOnly).toBe(true)
		const link = await prisma.orgLocationSocialMedia.findUnique({
			where: { orgLocationId_socialMediaId: { socialMediaId: saved.id, orgLocationId: locationId } },
		})
		expect(link).not.toBeNull()

		await prisma.orgSocialMedia.deleteMany({ where: { id: saved.id } })
	})
})

test.describe.serial('Location accessibility & address fields (org location edit page)', () => {
	test('cycling Accessible -> Not accessible -> No info never errors, and a later unrelated save still works', async ({
		page,
	}, testInfo) => {
		testInfo.setTimeout(60000)
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))

		await page.goto(`/org/${orgSlug}/${locationId}/edit`)

		const openAddressDrawer = () => page.getByText('Testville').first().click()

		// A generous timeout on the drawer-close checks below - this hits the real local dev server/DB,
		// which gets measurably slower under heavy parallel local test-worker load (unrelated to the app
		// itself; CI always runs this project with workers:1, per playwright.config.ts).
		const drawerCloses = () =>
			expect(page.getByRole('heading', { name: 'Edit Location' })).not.toBeVisible({ timeout: 15000 })

		await openAddressDrawer()
		await page.getByRole('radio', { name: 'Accessible', exact: true }).check()
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()
		await drawerCloses()

		await openAddressDrawer()
		await page.getByRole('radio', { name: 'Not accessible' }).check()
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()
		await drawerCloses()

		await openAddressDrawer()
		await page.getByRole('radio', { name: 'No info' }).check()
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()
		await drawerCloses()

		// Regression check for the real "bricking" bug: a subsequent, unrelated save on this same
		// location must still succeed after accessibility has been cleared.
		await openAddressDrawer()
		await page.getByRole('textbox', { name: 'Name' }).fill('E2E Test Location (renamed)')
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()
		await drawerCloses()

		// Confirms the save actually persisted (not just that the drawer closed without error).
		const renamed = await prisma.orgLocation.findUniqueOrThrow({
			where: { id: locationId },
			select: { name: true },
		})
		expect(renamed.name).toBe('E2E Test Location (renamed)')

		expect(errors).toEqual([])
	})

	test('editing City, State, and Postal code saves and persists them', async ({ page }) => {
		// Guarantees the State <Select> has real options regardless of which country the shared beforeAll
		// happened to pick (govDistOptions is empty - and the Select disabled - for a country with no
		// gov-dist entries at all).
		const countryWithStates = await prisma.country.findFirstOrThrow({
			where: { govDist: { some: {} } },
			select: { id: true },
		})
		await prisma.orgLocation.update({
			where: { id: locationId },
			data: { country: { connect: { id: countryWithStates.id } } },
		})

		await page.goto(`/org/${orgSlug}/${locationId}/edit`)
		await page.getByText('Testville').first().click()

		const dialog = page.getByRole('dialog')
		// Street1 is deliberately NOT covered here - under AddressVisibility.FULL (this fixture's value),
		// it renders as a Google Places autocomplete combobox (AddressAutocompleteField), not a plain
		// text field; driving it would mean depending on a real external API call. City/State/Postal code
		// all render as plain fields under FULL, which is what's exercised below.
		const cityField = dialog.getByRole('textbox', { name: 'City' })
		await expect(cityField).toHaveValue('Testville')
		const newCity = `E2E City ${Date.now()}`
		await cityField.fill(newCity)

		await dialog.getByRole('combobox', { name: 'State' }).click()
		await page.getByRole('option').first().click()

		const postalField = dialog.getByRole('textbox', { name: 'Postal code' })
		const newPostal = '90210'
		await postalField.fill(newPostal)

		await dialog.getByRole('button', { name: /^save$/i }).click()
		await expect(page.getByRole('heading', { name: 'Edit Location' })).not.toBeVisible({ timeout: 15000 })

		const saved = await prisma.orgLocation.findUniqueOrThrow({
			where: { id: locationId },
			select: { city: true, postCode: true, govDistId: true },
		})
		expect(saved.city).toBe(newCity)
		expect(saved.postCode).toBe(newPostal)
		expect(saved.govDistId).not.toBeNull()
	})
})
