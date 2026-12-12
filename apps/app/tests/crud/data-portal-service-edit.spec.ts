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

		// `forServiceEditDrawer`'s query stays `enabled: !createNew` for this drawer instance's whole
		// lifetime (createNew never flips back to false), so this same instance never transitions to the
		// full edit view after saving - it keeps showing the create-mode placeholder body. The real,
		// durable confirmation is the row landing in Postgres, not anything re-rendering in this drawer.
		await expect
			.poll(
				async () =>
					prisma.orgService.findFirst({
						where: { organizationId: newOrgId, serviceName: { tsKey: { text: newServiceName } } },
						select: { id: true, published: true },
					}),
				{ timeout: 15000 }
			)
			.not.toBeNull()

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

	test('creating a second service from the same drawer instance (no reload) does not overwrite the first', async ({
		page,
	}) => {
		// Regression coverage for a real bug: this drawer instance never unmounts between uses (it's a
		// single static element in the page tree, not re-created per click), and before `serviceUpsert`'s
		// `onSuccess` started regenerating the id/blanking the form on a successful create, a second
		// "Add new service" click in the same page load reopened the same instance pre-filled with the
		// first service's name - editing and saving that silently renamed/overwrote the first service
		// instead of creating a second row, since the upsert is keyed on an id that never changed.
		const firstName = `E2E Second-Create Regression First ${Date.now()}`
		const secondName = `E2E Second-Create Regression Second ${Date.now()}`
		await page.goto(`/org/${newOrgSlug}/${newLocationId}/edit`)

		const addButton = page.getByRole('button', { name: 'Add new service' })
		const dialog = page.getByRole('dialog')
		const nameField = dialog.getByRole('textbox', { name: 'Service Name' })

		await addButton.click()
		await expect(nameField).toHaveValue('')
		await nameField.fill(firstName)
		await dialog.getByRole('button', { name: /^save$/i }).click()
		await expect
			.poll(
				async () =>
					prisma.orgService.findFirst({
						where: { organizationId: newOrgId, serviceName: { tsKey: { text: firstName } } },
						select: { id: true },
					}),
				{ timeout: 15000 }
			)
			.not.toBeNull()
		await dialog.getByRole('button', { name: /close/i }).click()
		await expect(nameField).not.toBeVisible({ timeout: 15000 })

		// Same page load, same drawer instance, no reload - the exact path that used to overwrite the
		// first service. A blank name field here (rather than the first service's name) is itself part of
		// the fix.
		await addButton.click()
		await expect(nameField).toBeVisible()
		await expect(nameField).toHaveValue('')
		await nameField.fill(secondName)
		await dialog.getByRole('button', { name: /^save$/i }).click()
		await expect
			.poll(
				async () =>
					prisma.orgService.findFirst({
						where: { organizationId: newOrgId, serviceName: { tsKey: { text: secondName } } },
						select: { id: true },
					}),
				{ timeout: 15000 }
			)
			.not.toBeNull()

		const [first, second] = await Promise.all([
			prisma.orgService.findFirstOrThrow({
				where: { organizationId: newOrgId, serviceName: { tsKey: { text: firstName } } },
				select: { id: true },
			}),
			prisma.orgService.findFirstOrThrow({
				where: { organizationId: newOrgId, serviceName: { tsKey: { text: secondName } } },
				select: { id: true },
			}),
		])
		expect(first.id).not.toBe(second.id)
	})
})
