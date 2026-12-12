import { expect, test } from '@playwright/test'
import dotenv from 'dotenv'
import dotenvExpand from 'dotenv-expand'

import path from 'node:path'

/**
 * Real browser coverage for the "Shared contact info" warning (LinkedItemSaveWarning.tsx), shipped across
 * commits 4e4e398d8/64e5b2063/516d11a27/a398c4f20 with zero browser verification until now. A contact item
 * that's linked to one or more locations is the same underlying row shown in multiple places - editing it
 * from the org level changes it everywhere it's linked, and this warns before saving.
 *
 * Covers all four contact types (Website, Email, Phone, Social Media) - each gets its own linked fixture and
 * its own cancel/confirm pair, rather than assuming the shared `useLinkedItemSaveWarning`/
 * `LinkedItemSaveWarningModal` components behave identically for all four just because the code is shared.
 *
 * `assertEditableFromContext` (the server-side counterpart enforced in the same commits, blocking an
 * `editContext: 'location'` claim on a non-location-only item) is NOT covered here: the UI never exposes an
 * edit affordance for such an item from a location page in the first place, so there's no legitimate click
 * path to it - the only way to reach it is a direct API call bypassing the UI, which is exactly what the
 * existing handler-level tests (updated in 64e5b2063) already exercise.
 */

let orgId: string
let orgSlug: string
let locationId: string
let websiteId: string
let emailId: string
let phoneId: string
let socialMediaId: string
let prisma: typeof import('@weareinreach/db').prisma
let generateId: typeof import('@weareinreach/db').generateId

test.beforeAll(async () => {
	dotenvExpand.expand(dotenv.config({ path: path.resolve(__dirname, '../../../../.env'), override: true }))
	const dbModule = (await import('@weareinreach/db')) as unknown as {
		default: typeof import('@weareinreach/db')
	}
	;({ prisma, generateId } = dbModule.default)

	const source = await prisma.source.findFirstOrThrow({ select: { id: true } })
	const country = await prisma.country.findFirstOrThrow({ select: { id: true } })

	orgId = generateId('organization')
	orgSlug = `e2e-linked-org-${orgId.slice(-10).toLowerCase()}`
	await prisma.organization.create({
		data: {
			id: orgId,
			name: 'E2E Linked-Item Test Org',
			slug: orgSlug,
			sourceId: source.id,
			published: true,
		},
	})

	locationId = generateId('orgLocation')
	await prisma.orgLocation.create({
		data: {
			id: locationId,
			name: 'E2E Linked-Item Location',
			city: 'Testville',
			country: { connect: { id: country.id } },
			addressVisibility: 'FULL',
			organization: { connect: { id: orgId } },
		},
	})

	// An org-level (not location-only) website, additionally linked to the location via the join table -
	// this is what makes it "shared": editing it from the org page would also change what the location shows.
	websiteId = generateId('orgWebsite')
	await prisma.orgWebsite.create({
		data: {
			id: websiteId,
			url: 'https://e2e-linked-website.example.org',
			orgLocationOnly: false,
			organization: { connect: { id: orgId } },
			locations: { create: [{ location: { connect: { id: locationId } } }] },
		},
	})

	// Same "shared" shape as the website above, one fixture per remaining contact type - this is what
	// actually proves the warning/useLinkedItemSaveWarning mechanism holds for all four drawers, not just
	// assumed true from them sharing the same component.
	// OrgEmail links to Organization through a join model (OrganizationEmail[]), not a direct FK, unlike
	// OrgWebsite/OrgSocialMedia above/below.
	emailId = generateId('orgEmail')
	await prisma.orgEmail.create({
		data: {
			id: emailId,
			email: 'e2e-linked-email@example.org',
			locationOnly: false,
			organization: { create: [{ organization: { connect: { id: orgId } } }] },
			locations: { create: [{ location: { connect: { id: locationId } } }] },
		},
	})

	// OrgPhone also links through a join model (OrganizationPhone?, singular/optional here rather than an
	// array), not a direct FK.
	const phoneType = await prisma.phoneType.findFirstOrThrow({ select: { id: true } })
	phoneId = generateId('orgPhone')
	await prisma.orgPhone.create({
		data: {
			id: phoneId,
			number: '+12025550143',
			locationOnly: false,
			country: { connect: { id: country.id } },
			phoneType: { connect: { id: phoneType.id } },
			organization: { create: { organization: { connect: { id: orgId } } } },
			locations: { create: [{ location: { connect: { id: locationId } } }] },
		},
	})

	const socialMediaService = await prisma.socialMediaService.findFirstOrThrow({ select: { id: true } })
	socialMediaId = generateId('orgSocialMedia')
	await prisma.orgSocialMedia.create({
		data: {
			id: socialMediaId,
			username: 'e2e-linked-handle',
			url: 'https://example.org/e2e-linked-handle',
			orgLocationOnly: false,
			service: { connect: { id: socialMediaService.id } },
			organization: { connect: { id: orgId } },
			locations: { create: [{ location: { connect: { id: locationId } } }] },
		},
	})
})

test.afterAll(async () => {
	await prisma.orgWebsite.deleteMany({ where: { id: websiteId } })
	await prisma.orgEmail.deleteMany({ where: { id: emailId } })
	await prisma.orgPhone.deleteMany({ where: { id: phoneId } })
	await prisma.orgSocialMedia.deleteMany({ where: { id: socialMediaId } })
	await prisma.orgLocation.deleteMany({ where: { id: locationId } })
	await prisma.organization.deleteMany({ where: { id: orgId } })
})

const warningDialog = (page: import('@playwright/test').Page) =>
	page.getByRole('dialog', { name: 'Shared contact info' })

const BASE_URL = 'https://e2e-linked-website.example.org'

// Both tests below mutate the same shared website fixture - .serial() keeps them from running
// concurrently on different workers and racing each other's beforeEach reset against the other's save.
test.describe.serial('Linked contact item - "Shared contact info" save warning', () => {
	// Independent of test order/outcome - each test resets to a known starting value rather than relying on
	// a previous test leaving the record in a particular state.
	test.beforeEach(async () => {
		await prisma.orgWebsite.update({ where: { id: websiteId }, data: { url: BASE_URL } })
	})

	test('canceling the warning leaves the edit unsaved', async ({ page }) => {
		await page.goto(`/org/${orgSlug}/edit`)
		await page.getByText('e2e-linked-website.example.org').click()

		const urlField = page.getByRole('textbox', { name: /website url/i })
		// The field remounts once the detail query resolves (WebsiteDrawer's own documented behavior, keyed
		// off the query's data) - filling before that happens gets silently discarded by the remount, leaving
		// the form non-dirty and Save permanently disabled. Waiting for the pre-edit value first guarantees
		// the remount has already happened.
		await expect(urlField).toHaveValue(BASE_URL)
		await urlField.fill('https://e2e-linked-website-CANCELED.example.org')
		// Only the drawer itself is open at this point (the warning modal below only appears once Save is
		// clicked), so an unscoped dialog role is unambiguous here.
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()

		await expect(warningDialog(page)).toBeVisible()
		await expect(warningDialog(page).getByText('E2E Linked-Item Location')).toBeVisible()
		await warningDialog(page)
			.getByRole('button', { name: /^cancel$/i })
			.click()
		await expect(warningDialog(page)).not.toBeVisible()

		const saved = await prisma.orgWebsite.findUniqueOrThrow({
			where: { id: websiteId },
			select: { url: true },
		})
		expect(saved.url).toBe(BASE_URL)
	})

	test('confirming the warning saves the edit', async ({ page }) => {
		await page.goto(`/org/${orgSlug}/edit`)
		await page.getByText('e2e-linked-website.example.org').click()

		const urlField = page.getByRole('textbox', { name: /website url/i })
		await expect(urlField).toHaveValue(BASE_URL)
		const confirmedUrl = `https://e2e-linked-website-confirmed-${Date.now()}.example.org`
		await urlField.fill(confirmedUrl)
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()

		await expect(warningDialog(page)).toBeVisible()
		await warningDialog(page)
			.getByRole('button', { name: /^save$/i })
			.click()
		await expect(warningDialog(page)).not.toBeVisible({ timeout: 15000 })

		const saved = await prisma.orgWebsite.findUniqueOrThrow({
			where: { id: websiteId },
			select: { url: true },
		})
		expect(saved.url).toBe(confirmedUrl)
	})
})

const BASE_EMAIL = 'e2e-linked-email@example.org'

test.describe.serial('Linked contact item - Email save warning', () => {
	test.beforeEach(async () => {
		await prisma.orgEmail.update({ where: { id: emailId }, data: { email: BASE_EMAIL } })
	})

	test('canceling the warning leaves the edit unsaved', async ({ page }) => {
		await page.goto(`/org/${orgSlug}/edit`)
		await page.getByText(BASE_EMAIL).click()

		const emailField = page.getByRole('dialog').getByRole('textbox', { name: /email/i })
		await expect(emailField).toHaveValue(BASE_EMAIL)
		await emailField.fill('e2e-linked-email-CANCELED@example.org')
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()

		await expect(warningDialog(page)).toBeVisible()
		await expect(warningDialog(page).getByText('E2E Linked-Item Location')).toBeVisible()
		await warningDialog(page)
			.getByRole('button', { name: /^cancel$/i })
			.click()
		await expect(warningDialog(page)).not.toBeVisible()

		const saved = await prisma.orgEmail.findUniqueOrThrow({ where: { id: emailId }, select: { email: true } })
		expect(saved.email).toBe(BASE_EMAIL)
	})

	test('confirming the warning saves the edit', async ({ page }) => {
		await page.goto(`/org/${orgSlug}/edit`)
		await page.getByText(BASE_EMAIL).click()

		const emailField = page.getByRole('dialog').getByRole('textbox', { name: /email/i })
		await expect(emailField).toHaveValue(BASE_EMAIL)
		const confirmedEmail = `e2e-linked-email-confirmed-${Date.now()}@example.org`
		await emailField.fill(confirmedEmail)
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()

		await expect(warningDialog(page)).toBeVisible()
		await warningDialog(page)
			.getByRole('button', { name: /^save$/i })
			.click()
		await expect(warningDialog(page)).not.toBeVisible({ timeout: 15000 })

		const saved = await prisma.orgEmail.findUniqueOrThrow({ where: { id: emailId }, select: { email: true } })
		expect(saved.email).toBe(confirmedEmail)
	})

	// A genuinely different action from the two tests above: those edit the shared item's own field from the
	// ORG page. This unlinks it from the LOCATION instead - the "Unlink from this location" control that
	// Emails.tsx's `LinkedFromOrgNote` renders next to an org-shared item on a location's own edit page
	// (confirmed this is the only reachable unlink path for this fixture shape: an org-level/shared item
	// never renders as a clickable EmailDrawer trigger on a location page - only via this list-level control,
	// never the drawer's own internal "Unlink from this location" button, which this exact item/context
	// combination can't reach at all). Last in this serial block since it's a one-way action for this fixture.
	test('"Unlink from this location" removes it from the location but leaves it on the organization', async ({
		page,
	}) => {
		await page.goto(`/org/${orgSlug}/${locationId}/edit`)
		// This fixture links all four contact types to the same location, so all four sections render their
		// own "Unlink from this location" control at once - same section-order convention as the "Create
		// new"/"Link or create new..." triggers elsewhere in this suite (website, phone, email, socialMedia).
		await page.getByRole('button', { name: 'Unlink from this location' }).nth(2).click()

		await expect
			.poll(
				async () =>
					prisma.orgLocationEmail.findUnique({
						where: { orgEmailId_orgLocationId: { orgEmailId: emailId, orgLocationId: locationId } },
					}),
				{ timeout: 15000 }
			)
			.toBeNull()

		// Still on the organization - unlinking only removes this one location's association.
		const stillOnOrg = await prisma.organizationEmail.findFirst({ where: { orgEmailId: emailId } })
		expect(stillOnOrg).not.toBeNull()

		// Re-link it so this fixture is back to its expected shape - this test is the last one in the
		// block, but `afterAll` only deletes the row itself, not any assumption about its link state.
		await prisma.orgLocationEmail.create({ data: { orgEmailId: emailId, orgLocationId: locationId } })
	})
})

// The contact-list item (ContactInfo/PhoneNumbers.tsx) displays the international format with spaces;
// the drawer's own number field (PhoneNumberEntry) displays the national format with parens - these are
// genuinely different strings for the same number, not a typo.
const LIST_ITEM_PHONE_DISPLAY = '+1 202 555 0143'
const FORM_FIELD_PHONE_DISPLAY = '(202) 555-0143'

test.describe.serial('Linked contact item - Phone save warning', () => {
	test.beforeEach(async () => {
		await prisma.orgPhone.update({ where: { id: phoneId }, data: { number: '+12025550143' } })
	})

	test('canceling the warning leaves the edit unsaved', async ({ page }) => {
		await page.goto(`/org/${orgSlug}/edit`)
		await page.getByText(LIST_ITEM_PHONE_DISPLAY).click()

		const numberField = page.getByRole('dialog').getByRole('textbox', { name: /phone number/i })
		await expect(numberField).toHaveValue(FORM_FIELD_PHONE_DISPLAY)
		await numberField.fill('2025550144')
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()

		await expect(warningDialog(page)).toBeVisible()
		await expect(warningDialog(page).getByText('E2E Linked-Item Location')).toBeVisible()
		await warningDialog(page)
			.getByRole('button', { name: /^cancel$/i })
			.click()
		await expect(warningDialog(page)).not.toBeVisible()

		const saved = await prisma.orgPhone.findUniqueOrThrow({
			where: { id: phoneId },
			select: { number: true },
		})
		expect(saved.number).toBe('+12025550143')
	})

	test('confirming the warning saves the edit', async ({ page }) => {
		await page.goto(`/org/${orgSlug}/edit`)
		await page.getByText(LIST_ITEM_PHONE_DISPLAY).click()

		const numberField = page.getByRole('dialog').getByRole('textbox', { name: /phone number/i })
		await expect(numberField).toHaveValue(FORM_FIELD_PHONE_DISPLAY)
		await numberField.fill('2025550145')
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()

		await expect(warningDialog(page)).toBeVisible()
		await warningDialog(page)
			.getByRole('button', { name: /^save$/i })
			.click()
		await expect(warningDialog(page)).not.toBeVisible({ timeout: 15000 })

		const saved = await prisma.orgPhone.findUniqueOrThrow({
			where: { id: phoneId },
			select: { number: true },
		})
		expect(saved.number).toBe('+12025550145')
	})

	// Same reasoning as Email's own unlink test above - this org-shared phone never renders as a clickable
	// PhoneDrawer trigger on a location page, only via PhoneNumbers.tsx's own `LinkedFromOrgNote`.
	test('"Unlink from this location" removes it from the location but leaves it on the organization', async ({
		page,
	}) => {
		await page.goto(`/org/${orgSlug}/${locationId}/edit`)
		await page.getByRole('button', { name: 'Unlink from this location' }).nth(1).click()

		await expect
			.poll(
				async () =>
					prisma.orgLocationPhone.findUnique({
						where: { orgLocationId_phoneId: { phoneId, orgLocationId: locationId } },
					}),
				{ timeout: 15000 }
			)
			.toBeNull()

		const stillOnOrg = await prisma.organizationPhone.findFirst({ where: { phoneId } })
		expect(stillOnOrg).not.toBeNull()

		await prisma.orgLocationPhone.create({ data: { phoneId, orgLocationId: locationId } })
	})
})

const BASE_HANDLE = 'e2e-linked-handle'

test.describe.serial('Linked contact item - Social Media save warning', () => {
	test.beforeEach(async () => {
		await prisma.orgSocialMedia.update({ where: { id: socialMediaId }, data: { username: BASE_HANDLE } })
	})

	test('canceling the warning leaves the edit unsaved', async ({ page }) => {
		await page.goto(`/org/${orgSlug}/edit`)
		await page.getByText(`(${BASE_HANDLE})`).click()

		const usernameField = page.getByRole('dialog').getByRole('textbox', { name: /username/i })
		await expect(usernameField).toHaveValue(BASE_HANDLE)
		await usernameField.fill('e2e-linked-handle-CANCELED')
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()

		await expect(warningDialog(page)).toBeVisible()
		await expect(warningDialog(page).getByText('E2E Linked-Item Location')).toBeVisible()
		await warningDialog(page)
			.getByRole('button', { name: /^cancel$/i })
			.click()
		await expect(warningDialog(page)).not.toBeVisible()

		const saved = await prisma.orgSocialMedia.findUniqueOrThrow({
			where: { id: socialMediaId },
			select: { username: true },
		})
		expect(saved.username).toBe(BASE_HANDLE)
	})

	test('confirming the warning saves the edit', async ({ page }) => {
		await page.goto(`/org/${orgSlug}/edit`)
		await page.getByText(`(${BASE_HANDLE})`).click()

		const usernameField = page.getByRole('dialog').getByRole('textbox', { name: /username/i })
		await expect(usernameField).toHaveValue(BASE_HANDLE)
		const confirmedHandle = `e2e-linked-handle-confirmed-${Date.now()}`
		await usernameField.fill(confirmedHandle)
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /^save$/i })
			.click()

		await expect(warningDialog(page)).toBeVisible()
		await warningDialog(page)
			.getByRole('button', { name: /^save$/i })
			.click()
		await expect(warningDialog(page)).not.toBeVisible({ timeout: 15000 })

		const saved = await prisma.orgSocialMedia.findUniqueOrThrow({
			where: { id: socialMediaId },
			select: { username: true },
		})
		expect(saved.username).toBe(confirmedHandle)
	})

	// Same reasoning as Email/Phone's own unlink tests above. Unlike those two, OrgSocialMedia links to
	// Organization via a direct FK (not a join model) - confirmed unaffected by unlinking a location, which
	// only ever touches the OrgLocationSocialMedia join row.
	test('"Unlink from this location" removes it from the location but leaves it on the organization', async ({
		page,
	}) => {
		await page.goto(`/org/${orgSlug}/${locationId}/edit`)
		await page.getByRole('button', { name: 'Unlink from this location' }).nth(3).click()

		await expect
			.poll(
				async () =>
					prisma.orgLocationSocialMedia.findUnique({
						where: { orgLocationId_socialMediaId: { socialMediaId, orgLocationId: locationId } },
					}),
				{ timeout: 15000 }
			)
			.toBeNull()

		const stillOnOrg = await prisma.orgSocialMedia.findUniqueOrThrow({
			where: { id: socialMediaId },
			select: { organizationId: true },
		})
		expect(stillOnOrg.organizationId).toBe(orgId)

		await prisma.orgLocationSocialMedia.create({ data: { socialMediaId, orgLocationId: locationId } })
	})
})
