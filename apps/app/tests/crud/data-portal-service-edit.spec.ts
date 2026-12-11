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
})
