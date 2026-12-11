import { expect, test } from '@playwright/test'
import dotenv from 'dotenv'
import dotenvExpand from 'dotenv-expand'

import path from 'node:path'

/**
 * Real browser coverage for the Data Portal's user-access-management table (UserTable.tsx), the exact UI flow
 * that surfaced a real deadlock in mutation.toggleDataPortalAccess.handler.ts this session (an explicit row
 * lock combined with this app's audited-write extension, which nests its own transaction per write - see that
 * handler's own comments and its .realdb.test.ts for the full story). Fixed by removing the lock so this
 * handler reads-then-writes like every other handler in the codebase. Had unit/API coverage but no
 * browser-level verification until now.
 *
 * Uses a throwaway `User` row created directly via Prisma, not the shared `crud` test account itself - this
 * flow grants/revokes real permissions, so it gets its own disposable target rather than touching the account
 * other tests in this suite authenticate as.
 */

let testUserId: string
let testUserEmail: string
let prisma: typeof import('@weareinreach/db').prisma
let generateId: typeof import('@weareinreach/db').generateId

test.beforeAll(async () => {
	dotenvExpand.expand(dotenv.config({ path: path.resolve(__dirname, '../../../../.env'), override: true }))
	const dbModule = (await import('@weareinreach/db')) as unknown as {
		default: typeof import('@weareinreach/db')
	}
	;({ prisma, generateId } = dbModule.default)

	const userType = await prisma.userType.findFirstOrThrow({ select: { id: true } })

	testUserId = generateId('user')
	testUserEmail = `e2e-manage-users-${Date.now()}@example.org`
	await prisma.user.create({
		data: {
			id: testUserId,
			name: 'E2E Manage-Users Test User',
			email: testUserEmail,
			userType: { connect: { id: userType.id } },
		},
	})
})

test.afterAll(async () => {
	await prisma.userPermission.deleteMany({ where: { userId: testUserId } })
	await prisma.user.deleteMany({ where: { id: testUserId } })
})

test.describe('Data Portal access management', () => {
	test('granting and then revoking Manager access persists and displays correctly', async ({ page }) => {
		await page.goto('/data-portal/manage-users')

		// The access-level dropdown renders low enough on the page to sit directly under the cookie-consent
		// banner (fixed to the viewport bottom) - a click on "Manager Access" lands on the banner instead of
		// the option underneath it unless this is dismissed first. Same overlap class as #2068, just a
		// different page/control than the one that bug was filed against.
		const cookieBanner = page.getByText('We use necessary cookies to make our site work')
		if (await cookieBanner.isVisible().catch(() => false)) {
			await page.getByRole('button', { name: 'Accept', exact: true }).click()
			await expect(cookieBanner).not.toBeVisible()
		}

		await page.getByPlaceholder('Search Users').fill(testUserEmail)

		const row = page.getByRole('row', { name: new RegExp(testUserEmail) })
		await expect(row).toBeVisible({ timeout: 15000 })

		// The access-level Select isn't inline in the row - it's behind a "Manage Data Portal Access" icon
		// button (UserTable.tsx's ManageAccessAction) that opens a Mantine Popover. The Tooltip-wrapped
		// ActionIcon has no accessible name at all (confirmed via a real failed run's a11y snapshot - every
		// action button renders as a bare `button: - img`), so it's targeted by its icon name instead. The
		// Popover's dropdown also portals outside the table's DOM, so the Select is looked up from `page`,
		// not `row`, once opened.
		const openAccessPopover = () => row.locator('button:has(iconify-icon[icon="carbon:user-role"])').click()
		const accessSelect = page.getByPlaceholder('Select access')
		// The "Data Portal Access Level" column's own cell (static text, separate from the Select above) -
		// confirmed via a real run's screenshot that selecting an option correctly writes to the DB and the
		// table correctly refetches and re-renders this cell, but that refetch also unmounts/closes the
		// Popover (and the Select inside it) as a side effect, rather than leaving it open showing the new
		// value - checking this cell, not the (by-then-closed) Select, is the real way to confirm the UI
		// reflects the change.
		const accessLevelCell = row.getByRole('cell').nth(5)

		await openAccessPopover()
		await expect(accessSelect).toHaveValue('None')

		await accessSelect.click()
		await page.getByRole('option', { name: 'Manager Access' }).click()
		await expect(accessLevelCell).toHaveText('Manager Access', { timeout: 15000 })

		const grantedPermission = await prisma.userPermission.findFirst({
			where: { userId: testUserId, authorized: true },
			select: { permission: { select: { name: true } } },
		})
		expect(grantedPermission?.permission.name).toBe('dataPortalManager')

		// Revoke it back to None - confirms the same row/control round-trips cleanly, not just a one-way
		// grant. The refetch above closed the popover, so it needs reopening.
		await openAccessPopover()
		await accessSelect.click()
		await page.getByRole('option', { name: 'None' }).click()
		await expect(accessLevelCell).toHaveText('None', { timeout: 15000 })

		const revokedPermission = await prisma.userPermission.findFirst({
			where: { userId: testUserId, authorized: true },
		})
		expect(revokedPermission).toBeNull()
	})
})
