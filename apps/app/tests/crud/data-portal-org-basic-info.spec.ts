import { expect, test } from '@playwright/test'
import dotenv from 'dotenv'
import dotenvExpand from 'dotenv-expand'

import path from 'node:path'

/**
 * Real browser coverage for editing an organization's own name/description (ListingBasicInfo,
 * organization.updateBasic) on the org edit page - previously unit/API coverage only. Unlike every other
 * edit-page flow this session covered, this one saves via the page-wide "Save Changes" button in the Navbar
 * (useEditMode's saveEvent pub/sub), not a per-field Save button - edited fields just mark the form dirty,
 * enabling that button.
 *
 * Also covers the location-page analog of the same flow: `/org/[slug]/[orgLocationId]/edit` renders the same
 * `ListingBasicInfo` component (`location` prop set instead), but saves through a different mutation
 * (`page.LocationEditUpdate`, confirmed to write `OrgLocation.name` directly) via the same page-wide Save
 * Changes button - a genuinely different code path from the org case above, never exercised until now.
 */

let orgId: string
let orgSlug: string
let locationId: string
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
	orgSlug = `e2e-basicinfo-org-${orgId.slice(-10).toLowerCase()}`
	await prisma.organization.create({
		data: { id: orgId, name: 'E2E Basic Info Test Org', slug: orgSlug, sourceId: source.id, published: true },
	})

	locationId = generateId('orgLocation')
	await prisma.orgLocation.create({
		data: {
			id: locationId,
			name: 'E2E Basic Info Test Location',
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

test.describe('Organization basic info edit (org edit page)', () => {
	test('editing the name and saving via the page-wide Save Changes button persists it', async ({ page }) => {
		await page.goto(`/org/${orgSlug}/edit`)

		// The name field (InlineTextInput, styled as an h2) has no accessible name/label at all - it's the
		// very first textbox rendered on the page (ListingBasicInfo renders before everything else).
		const nameField = page.getByRole('textbox').first()
		await expect(nameField).toHaveValue('E2E Basic Info Test Org')

		const newName = `E2E Basic Info Renamed ${Date.now()}`
		await nameField.fill(newName)

		const saveChangesButton = page.getByRole('button', { name: 'Save changes' })
		await expect(saveChangesButton).toBeEnabled()
		await saveChangesButton.click()

		// Still the same InlineTextInput (edit mode never swaps to a display heading). This alone isn't
		// proof the save landed server-side though - `updateBasic`'s `onMutate` sets this value
		// optimistically the instant the mutation fires, before the server round trip even starts.
		await expect(nameField).toHaveValue(newName, { timeout: 15000 })

		await expect
			.poll(
				async () => {
					const saved = await prisma.organization.findUniqueOrThrow({
						where: { id: orgId },
						select: { name: true },
					})
					return saved.name
				},
				{ timeout: 15000 }
			)
			.toBe(newName)
	})
})

test.describe('Location basic info edit (org location edit page)', () => {
	test('editing the name and saving via the page-wide Save Changes button persists it', async ({ page }) => {
		await page.goto(`/org/${orgSlug}/${locationId}/edit`)

		// Same reasoning as the org-level field above: no accessible name/label, first textbox on the page.
		const nameField = page.getByRole('textbox').first()
		await expect(nameField).toHaveValue('E2E Basic Info Test Location')

		const newName = `E2E Basic Info Location Renamed ${Date.now()}`
		await nameField.fill(newName)

		const saveChangesButton = page.getByRole('button', { name: 'Save changes' })
		await expect(saveChangesButton).toBeEnabled()
		await saveChangesButton.click()

		await expect(nameField).toHaveValue(newName, { timeout: 15000 })

		await expect
			.poll(
				async () => {
					const saved = await prisma.orgLocation.findUniqueOrThrow({
						where: { id: locationId },
						select: { name: true },
					})
					return saved.name
				},
				{ timeout: 15000 }
			)
			.toBe(newName)
	})
})
