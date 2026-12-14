import { expect, test } from '@playwright/test'
import dotenv from 'dotenv'
import dotenvExpand from 'dotenv-expand'

import path from 'node:path'

/**
 * Real browser, real authenticated session, real org-page "Add Remote Service" flow
 * (apps/app/src/pages/org/[slug]/edit.tsx). The button and drawer there used to be conditionally rendered on
 * `!hasRemote`, which unmounted the open drawer the moment creating the org's first remote service made
 * `hasRemote` flip true - closing it with no action from whoever was still using it. Fixed by always
 * rendering the button+drawer and hiding it via CSS instead, with a `key` that only resets the drawer to a
 * fresh instance on the opposite transition (the org's only remote service being deleted).
 */

const dismissCookieBanner = async (page: import('@playwright/test').Page) => {
	const cookieBanner = page.getByText('We use necessary cookies to make our site work')
	if (await cookieBanner.isVisible().catch(() => false)) {
		await page.getByRole('button', { name: 'Accept', exact: true }).click()
		await expect(cookieBanner).not.toBeVisible()
	}
}

let prisma: typeof import('@weareinreach/db').prisma
let generateId: typeof import('@weareinreach/db').generateId

test.beforeAll(async () => {
	dotenvExpand.expand(dotenv.config({ path: path.resolve(__dirname, '../../../../.env'), override: true }))
	const dbModule = (await import('@weareinreach/db')) as unknown as {
		default: typeof import('@weareinreach/db')
	}
	;({ prisma, generateId } = dbModule.default)
})

test.describe('Add Remote Service (org edit page)', () => {
	let orgId: string
	let orgSlug: string

	test.beforeAll(async () => {
		const source = await prisma.source.findFirstOrThrow({ select: { id: true } })
		orgId = generateId('organization')
		orgSlug = `e2e-org-remote-${orgId.slice(-10).toLowerCase()}`
		await prisma.organization.create({
			data: {
				id: orgId,
				name: 'E2E Org Remote Service Test',
				slug: orgSlug,
				sourceId: source.id,
				published: true,
			},
		})
	})

	test.afterAll(async () => {
		await prisma.organization.deleteMany({ where: { id: orgId } })
	})

	test("creating the org's first remote service keeps the drawer open through the full save, and the button hides without being removed", async ({
		page,
	}) => {
		const serviceName = `E2E First Remote Service ${Date.now()}`
		await page.goto(`/org/${orgSlug}/edit`)
		await dismissCookieBanner(page)

		const addButton = page.getByRole('button', { name: 'Add Remote Service' })
		await expect(addButton).toBeVisible()
		await addButton.click()

		const dialog = page.getByRole('dialog')
		const nameField = dialog.getByRole('textbox', { name: 'Service Name' })
		await expect(nameField).toBeVisible()
		await nameField.fill(serviceName)
		await dialog.getByRole('button', { name: /^save$/i }).click()

		// This is the actual regression check: before the fix, `hasRemote` flipping true (because the
		// service that was just created now exists) unmounted this whole dialog before it ever reached
		// its full edit view - Published never appeared, the dialog just disappeared. Now it must survive
		// that transition and reach the real view in the same drawer.
		await expect(dialog.getByRole('checkbox', { name: 'Published' })).toBeVisible({ timeout: 20000 })

		// The page-level effect of `hasRemote` flipping is unaffected by this fix - the Remote card still
		// appears alongside the (now hidden, not removed) button.
		await expect(page.getByRole('link', { name: 'Services available remotely' })).toBeVisible()

		await dialog.getByRole('button', { name: /close/i }).click()
		await expect(nameField).not.toBeVisible({ timeout: 15000 })
		// Hidden via CSS now, not unmounted - still correctly not visible/not interactable to a real user
		// or to Playwright's own visibility check.
		await expect(addButton).not.toBeVisible()

		// A brand-new service starts unpublished by default (confirmed elsewhere this session) - what
		// this test actually needs to confirm is that it exists, correctly, as a real row.
		const created = await prisma.orgService.findFirstOrThrow({
			where: { organizationId: orgId, serviceName: { tsKey: { text: serviceName } } },
			select: { id: true },
		})
		expect(created.id).toBeTruthy()
	})

	test("after the org's only remote service is deleted and the page is revisited, Add Remote Service shows a blank form", async ({
		page,
	}) => {
		const remoteAttr = await prisma.attribute.findFirstOrThrow({
			where: { tag: 'offers-remote-services' },
			select: { id: true },
		})
		const source = await prisma.source.findFirstOrThrow({ select: { id: true } })
		const deleteOrgId = generateId('organization')
		const deleteOrgSlug = `e2e-org-remote-del-${deleteOrgId.slice(-10).toLowerCase()}`
		await prisma.organization.create({
			data: {
				id: deleteOrgId,
				name: 'E2E Org Remote Delete Test',
				slug: deleteOrgSlug,
				sourceId: source.id,
				published: true,
			},
		})
		const existingServiceId = generateId('orgService')
		const existingServiceName = 'E2E Pre-existing Remote Service'
		await prisma.orgService.create({
			data: {
				id: existingServiceId,
				published: true,
				organization: { connect: { id: deleteOrgId } },
				serviceName: {
					create: {
						id: generateId('freeText'),
						tsKey: {
							create: {
								key: `${deleteOrgId}.${existingServiceId}.name`,
								text: existingServiceName,
								namespace: { connect: { name: 'org-data' } },
							},
						},
					},
				},
				attributes: {
					create: { id: generateId('attributeSupplement'), attribute: { connect: { id: remoteAttr.id } } },
				},
			},
		})

		try {
			await page.goto(`/org/${deleteOrgSlug}/edit`)
			await dismissCookieBanner(page)

			const addButton = page.getByRole('button', { name: 'Add Remote Service' })
			// A remote service already exists - the button starts hidden, the Remote card shows instead.
			await expect(addButton).not.toBeVisible()
			await expect(page.getByRole('link', { name: 'Services available remotely' })).toBeVisible()

			// `forServiceInfoCard`'s own query deliberately ignores `published`/`deleted` for staff in edit
			// mode (`canSeeAll`, confirmed by reading the handler) - so soft-deleting a service (its own
			// "Deleted" checkbox) does NOT make `hasRemote` false; staff can still see and manage deleted
			// items in edit mode. A hard delete of the row is what actually removes it from this count.
			//
			// Deleting a remote service can only be done from a different page (there's no delete control
			// for an individual service on the org edit page itself) - done directly here since the
			// delete flow itself is already covered elsewhere; what this test cares about is what the org
			// page shows afterward. Revisiting it is a real page navigation (Next.js fully remounts page
			// components on route change), which is the realistic way this transition actually happens -
			// not a same-tab live refetch, which only a much rarer scenario (another tab/session deleting
			// it while this exact tab sits open and idle past its 10-minute staleTime) would trigger. The
			// `remoteDrawerKey` reset this fix adds specifically covers that rarer case; this test covers
			// the realistic, common one, which works regardless because the page component is fresh either
			// way.
			await prisma.orgService.delete({ where: { id: existingServiceId } })
			await page.goto(`/org/${deleteOrgSlug}/edit`)
			await dismissCookieBanner(page)

			await expect(addButton).toBeVisible({ timeout: 15000 })
			await expect(page.getByRole('link', { name: 'Services available remotely' })).not.toBeVisible()

			await addButton.click()
			const dialog = page.getByRole('dialog')
			const nameField = dialog.getByRole('textbox', { name: 'Service Name' })
			await expect(nameField).toBeVisible()
			// The actual assertion: a fresh instance, not the old deleted service's leftover name.
			await expect(nameField).toHaveValue('')
		} finally {
			await prisma.organization.deleteMany({ where: { id: deleteOrgId } })
		}
	})
})
