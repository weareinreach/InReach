import { expect, test } from '@playwright/test'
import dotenv from 'dotenv'
import dotenvExpand from 'dotenv-expand'

import path from 'node:path'

/**
 * Real browser, real authenticated session, real staff service-edit flows (ServiceEditDrawer). Three flows
 * that shipped with unit/API coverage only, never a browser click-through:
 *
 * - Service description edit (c55e54757) - the actual original bug this whole testing effort traces back to
 *   ("Something went wrong saving this service" on description edits, SQSH's report). Builds its own service
 *   fixture rather than depending on any pre-existing data.
 * - Attribute attach (f6dcb04ad) - attaching a text-requiring attribute via ServiceEditDrawer's "Add Attribute"
 *   button.
 * - Service area creation (3a44d1cfa) - `createServiceArea` was rejecting every request before that fix.
 */

let orgId: string
let orgSlug: string
let locationId: string
let serviceId: string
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
	orgSlug = `e2e-service-org-${orgId.slice(-10).toLowerCase()}`
	await prisma.organization.create({
		data: { id: orgId, name: 'E2E Service Test Org', slug: orgSlug, sourceId: source.id, published: true },
	})

	locationId = generateId('orgLocation')
	await prisma.orgLocation.create({
		data: {
			id: locationId,
			name: 'E2E Service Test Location',
			city: 'Testville',
			country: { connect: { id: country.id } },
			addressVisibility: 'FULL',
			organization: { connect: { id: orgId } },
		},
	})

	serviceId = generateId('orgService')
	await prisma.orgService.create({
		data: {
			id: serviceId,
			published: true,
			organization: { connect: { id: orgId } },
			locations: { create: [{ location: { connect: { id: locationId } } }] },
			serviceName: {
				create: {
					id: generateId('freeText'),
					tsKey: {
						create: {
							key: `${orgId}.${serviceId}.name`,
							text: 'E2E Test Service',
							namespace: { connect: { name: 'org-data' } },
						},
					},
				},
			},
			description: {
				create: {
					id: generateId('freeText'),
					tsKey: {
						create: {
							key: `${orgId}.${serviceId}.description`,
							text: 'Original service description',
							namespace: { connect: { name: 'org-data' } },
						},
					},
				},
			},
		},
	})
})

test.afterAll(async () => {
	await prisma.serviceArea.deleteMany({ where: { orgServiceId: serviceId } })
	await prisma.organization.deleteMany({ where: { id: orgId } })
})

const openServiceDrawer = (page: import('@playwright/test').Page) =>
	page.getByText('E2E Test Service').first().click()

const drawerCloses = (page: import('@playwright/test').Page) =>
	expect(page.getByRole('textbox', { name: 'Description' })).not.toBeVisible({ timeout: 15000 })

// All three describes below share the one service fixture created in beforeAll (same drawer, same row) -
// .serial() keeps them from opening/editing it concurrently on different workers, which caused a real,
// observed race (one test's edit landing, then being immediately overwritten by another test's own write)
// when first written without it.
test.describe.serial('Service edit flows (shared service fixture)', () => {
	test.describe('Service description edit (original SQSH bug regression)', () => {
		test('editing an existing service description saves and persists on reopen', async ({ page }) => {
			await page.goto(`/org/${orgSlug}/${locationId}/edit`)
			await openServiceDrawer(page)

			const descriptionField = page.getByRole('textbox', { name: 'Description' })
			await expect(descriptionField).toHaveValue('Original service description')
			const newDescription = `Updated description ${Date.now()}`
			await descriptionField.fill(newDescription)
			await page
				.getByRole('dialog')
				.getByRole('button', { name: /^save$/i })
				.click()
			await drawerCloses(page)

			await openServiceDrawer(page)
			await expect(page.getByRole('textbox', { name: 'Description' })).toHaveValue(newDescription)
		})
	})

	test.describe('Service attribute attach', () => {
		test('attaching a text-requiring attribute succeeds', async ({ page }) => {
			await page.goto(`/org/${orgSlug}/${locationId}/edit`)
			await openServiceDrawer(page)

			await page.getByRole('button', { name: 'Add Attribute' }).click()
			// Neither this modal nor CoverageArea's below set a real accessible dialog name (both use ModalTitle,
			// just a close breadcrumb) - scoping by `.filter({ has })` on a known unique child instead of by role
			// name or DOM order (`.last()`) stays correct both while open and once it's gone (an empty filter
			// match reads as "not visible", which is exactly the closed state this is checking for).
			const categorySelect = page.getByRole('combobox', { name: 'Select Category' })
			const attributeDialog = page.getByRole('dialog').filter({ has: categorySelect })
			await categorySelect.click()
			await page.getByRole('option', { name: 'Eligibility Requirements' }).click()
			await attributeDialog.getByRole('combobox', { name: 'Select Attribute' }).click()
			await page.getByRole('option', { name: 'Other (free text description)' }).click()

			const textField = attributeDialog.getByRole('textbox', { name: 'Text' })
			await expect(textField).toBeVisible()
			await textField.fill('E2E attribute supplement text')
			await attributeDialog.getByRole('button', { name: /^save$/i }).click()
			await expect(attributeDialog).not.toBeVisible({ timeout: 15000 })

			const supplement = await prisma.attributeSupplement.findFirst({
				where: { serviceId, attribute: { tag: 'other-describe' } },
				select: { text: { select: { tsKey: { select: { text: true } } } } },
			})
			expect(supplement?.text?.tsKey.text).toBe('E2E attribute supplement text')
		})
	})

	test.describe('Service area creation', () => {
		test('adding a country-level service area succeeds', async ({ page }) => {
			await page.goto(`/org/${orgSlug}/${locationId}/edit`)
			await openServiceDrawer(page)

			await page.getByRole('button', { name: 'Add new service area' }).click()
			const countrySelect = page.getByPlaceholder('Select Country')
			const coverageDialog = page.getByRole('dialog').filter({ has: countrySelect })
			await countrySelect.click()
			await page.getByRole('option').first().click()
			await coverageDialog.getByRole('button', { name: /^add$/i }).click()
			await expect(coverageDialog).not.toBeVisible({ timeout: 15000 })

			const areaCount = await prisma.serviceArea.count({ where: { orgServiceId: serviceId } })
			expect(areaCount).toBeGreaterThan(0)
		})
	})

	test.describe('Service name edit', () => {
		test('editing an existing service name saves and persists on reopen', async ({ page }) => {
			await page.goto(`/org/${orgSlug}/${locationId}/edit`)
			await openServiceDrawer(page)

			const nameField = page.getByRole('textbox', { name: 'Service Name' })
			await expect(nameField).toHaveValue('E2E Test Service')
			const newName = `E2E Test Service Renamed ${Date.now()}`
			await nameField.fill(newName)
			await page
				.getByRole('dialog')
				.getByRole('button', { name: /^save$/i })
				.click()
			await drawerCloses(page)

			// `openServiceDrawer` (and every test after this one in this shared-fixture block) looks the
			// service up by its original literal display text - renamed back here so later tests still
			// find it, the same reason this block is `.serial()` in the first place.
			await page.getByText(newName).first().click()
			await expect(page.getByRole('textbox', { name: 'Service Name' })).toHaveValue(newName)
			await page.getByRole('textbox', { name: 'Service Name' }).fill('E2E Test Service')
			await page
				.getByRole('dialog')
				.getByRole('button', { name: /^save$/i })
				.click()
			await drawerCloses(page)

			const restored = await prisma.orgService.findUniqueOrThrow({
				where: { id: serviceId },
				select: { serviceName: { select: { tsKey: { select: { text: true } } } } },
			})
			expect(restored.serviceName?.tsKey.text).toBe('E2E Test Service')
		})
	})

	test.describe('Service visibility status', () => {
		test('toggling Published and Deleted saves and persists', async ({ page }) => {
			await page.goto(`/org/${orgSlug}/${locationId}/edit`)
			await openServiceDrawer(page)

			const publishedCheckbox = page.getByRole('checkbox', { name: 'Published' })
			const deletedCheckbox = page.getByRole('checkbox', { name: 'Deleted' })
			await expect(publishedCheckbox).toBeChecked()
			await expect(deletedCheckbox).not.toBeChecked()

			await publishedCheckbox.uncheck()
			await deletedCheckbox.check()
			await page
				.getByRole('dialog')
				.getByRole('button', { name: /^save$/i })
				.click()
			await drawerCloses(page)

			await expect
				.poll(
					async () => {
						const saved = await prisma.orgService.findUniqueOrThrow({
							where: { id: serviceId },
							select: { published: true, deleted: true },
						})
						return saved
					},
					{ timeout: 15000 }
				)
				.toEqual({ published: false, deleted: true })

			// Restored at the end - the Service area test above this block doesn't depend on either
			// flag, but leaving the shared fixture in its original state is cheap and avoids surprising
			// whichever test runs here next if this file grows further.
			await openServiceDrawer(page)
			await page.getByRole('checkbox', { name: 'Published' }).check()
			await page.getByRole('checkbox', { name: 'Deleted' }).uncheck()
			await page
				.getByRole('dialog')
				.getByRole('button', { name: /^save$/i })
				.click()
			await drawerCloses(page)

			const restored = await prisma.orgService.findUniqueOrThrow({
				where: { id: serviceId },
				select: { published: true, deleted: true },
			})
			expect(restored).toEqual({ published: true, deleted: false })
		})
	})
})

// Independent of the shared-fixture block above - creating a service doesn't touch that fixture's service
// row, so this gets its own org/location fixture instead of serializing after everything else in this file.
test.describe('Create new service (end-to-end)', () => {
	let newOrgId: string
	let newOrgSlug: string
	let newLocationId: string

	test.beforeAll(async () => {
		const source = await prisma.source.findFirstOrThrow({ select: { id: true } })
		const country = await prisma.country.findFirstOrThrow({ select: { id: true } })

		newOrgId = generateId('organization')
		newOrgSlug = `e2e-create-service-org-${newOrgId.slice(-10).toLowerCase()}`
		await prisma.organization.create({
			data: {
				id: newOrgId,
				name: 'E2E Create Service Org',
				slug: newOrgSlug,
				sourceId: source.id,
				published: true,
			},
		})

		newLocationId = generateId('orgLocation')
		await prisma.orgLocation.create({
			data: {
				id: newLocationId,
				name: 'E2E Create Service Location',
				city: 'Testville',
				country: { connect: { id: country.id } },
				addressVisibility: 'FULL',
				organization: { connect: { id: newOrgId } },
			},
		})
	})

	test.afterAll(async () => {
		await prisma.organization.deleteMany({ where: { id: newOrgId } })
	})

	test('creating a brand-new service from the location edit page persists it', async ({ page }) => {
		const newServiceName = `E2E Brand New Service ${Date.now()}`
		await page.goto(`/org/${newOrgSlug}/${newLocationId}/edit`)

		await page.getByRole('button', { name: 'Add new service' }).click()
		const dialog = page.getByRole('dialog')
		const nameField = dialog.getByRole('textbox', { name: 'Service Name' })
		await expect(nameField).toBeVisible()
		await expect(nameField).toHaveValue('')
		await nameField.fill(newServiceName)

		const saveButton = dialog.getByRole('button', { name: /^save$/i })
		await expect(saveButton).toBeEnabled()
		await saveButton.click()

		// The real data for a just-created service (Published/Deleted, hours, attributes, coverage area)
		// doesn't arrive in the save's own response - it lands a little later via a background refetch,
		// during which Close/Save stay blocked and Save keeps its loading spinner (see
		// `awaitingCreatedServiceData` in ServiceEditDrawer). Wait for that real transition - the Published
		// checkbox appearing - not just the DB write, before trying to close.
		await expect(dialog.getByRole('checkbox', { name: 'Published' })).toBeVisible({ timeout: 20000 })

		const created = await prisma.orgService.findFirstOrThrow({
			where: { organizationId: newOrgId, serviceName: { tsKey: { text: newServiceName } } },
			select: { id: true, published: true, locations: { select: { orgLocationId: true } } },
		})
		expect(created.locations.map((l) => l.orgLocationId)).toContain(newLocationId)

		// Close (now a no-op discard, since the post-save `form.reset` cleared dirty state) and confirm the
		// new service also shows up in the page's own "Associated services" list, not just in the database.
		// `getByRole('dialog')` alone also matches an unrelated page popover once this drawer is gone, so
		// check this drawer's own content (same pattern as `drawerCloses` above) rather than the role itself.
		await dialog.getByRole('button', { name: /close/i }).click()
		await expect(nameField).not.toBeVisible({ timeout: 15000 })
		await expect(page.getByText(newServiceName).first()).toBeVisible({ timeout: 15000 })
	})

	test('closing is blocked until the real data lands, and reopening correctly continues editing the same service', async ({
		page,
	}) => {
		// Regression coverage for a real bug and its fix: this drawer instance never unmounts between uses
		// (it's a single static element in the page tree, not re-created per click), and its own service id
		// is never regenerated - a brand-new service's real data (Published/Deleted, hours, attributes,
		// coverage area) only arrives after a background refetch, a little after the save itself completes.
		// An earlier, abandoned fix tried to close this gap by regenerating the drawer's id and blanking the
		// form right after save - that stopped the overwrite risk but also killed the legitimate transition
		// to the full edit view for the service that was just created. The actual fix: block Close (and
		// implicitly Save, since the form is no longer dirty) until that real data has landed
		// (`awaitingCreatedServiceData` in ServiceEditDrawer), instead of touching the id at all.
		//
		// The precise gating logic itself (Close blocked the instant save succeeds, before any real data has
		// arrived) is covered deterministically, with no network involved, in
		// packages/ui/components/data-portal/ServiceEditDrawer/index.test.tsx - that version controls exactly
		// when "the real data arrives" rather than waiting on a real, Crowdin-backed round trip, which is what
		// made an earlier version of this exact test flaky under load (failing runs consistently took ~33s,
		// right at this file's default 30s timeout; passing runs took a third of that - a real external
		// latency problem, not a logic defect). This test's job is narrower now: confirm the whole thing
		// actually works end-to-end against the real app, with enough time budgeted to not race that same
		// real latency.
		test.setTimeout(90_000)
		const serviceName = `E2E Close-Block Regression ${Date.now()}`
		await page.goto(`/org/${newOrgSlug}/${newLocationId}/edit`)

		const addButton = page.getByRole('button', { name: 'Add new service' })
		const dialog = page.getByRole('dialog')
		const nameField = dialog.getByRole('textbox', { name: 'Service Name' })
		const closeButton = dialog.getByRole('button', { name: /close/i })

		await addButton.click()
		await expect(nameField).toHaveValue('')
		await nameField.fill(serviceName)
		await dialog.getByRole('button', { name: /^save$/i }).click()

		// Wait for the real transition (Published checkbox appearing) - confirms the end-to-end save and
		// background refetch both actually succeed against the real app, not just that the UI logic reacts
		// correctly to a mocked result.
		await expect(dialog.getByRole('checkbox', { name: 'Published' })).toBeVisible({ timeout: 60_000 })
		await closeButton.click()
		await expect(nameField).not.toBeVisible({ timeout: 15000 })

		// Reopening the same trigger continues editing the same real service, not a blank form - saving
		// again must update that one row, never create a second, since nothing regenerates its id.
		await addButton.click()
		await expect(nameField).toHaveValue(serviceName)
		await dialog.getByRole('textbox', { name: 'Description' }).fill('Added on reopen')
		await dialog.getByRole('button', { name: /^save$/i }).click()

		// Poll the description text itself, not just a row count - the row already existed before this
		// second save, so a count check alone would pass before the update actually lands.
		await expect
			.poll(
				async () => {
					const found = await prisma.orgService.findFirst({
						where: { organizationId: newOrgId, serviceName: { tsKey: { text: serviceName } } },
						select: { description: { select: { tsKey: { select: { text: true } } } } },
					})
					return found?.description?.tsKey.text
				},
				{ timeout: 15000 }
			)
			.toBe('Added on reopen')

		const rowCount = await prisma.orgService.count({
			where: { organizationId: newOrgId, serviceName: { tsKey: { text: serviceName } } },
		})
		expect(rowCount).toBe(1)
	})
})
