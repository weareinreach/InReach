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
 * Covers Website only, as the representative case - Email/Phone/SocialMedia drawers share the exact same
 * `useLinkedItemSaveWarning`/`LinkedItemSaveWarningModal` components, so this isn't Website-specific logic.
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
})

test.afterAll(async () => {
	await prisma.orgWebsite.deleteMany({ where: { id: websiteId } })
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
