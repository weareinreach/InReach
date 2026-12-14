import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({ getAuditedClient: vi.fn() }))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: toggleDataPortalAccess } = await import('./mutation.toggleDataPortalAccess.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const PORTAL_PERMISSIONS = [
	{ id: 'perm_root', name: 'root' },
	{ id: 'perm_admin', name: 'dataPortalAdmin' },
	{ id: 'perm_manager', name: 'dataPortalManager' },
	{ id: 'perm_basic', name: 'dataPortalBasic' },
]

/**
 * `targetCurrentRole` is whatever the target's CURRENT best role is. Read via the same plain
 * `userPermission.findFirst` both before the write (the rank check) and after (reporting the new state to the
 * UI, not under test here) - no transaction-scoped lock or separate `tx`-bound mock needed since the
 * transaction itself now only does the two writes (deleteMany/upsert).
 */
const mockPrisma = (targetCurrentRole: string | null) => {
	const tx = {
		userPermission: {
			deleteMany: vi.fn(),
			upsert: vi.fn(),
		},
	}
	getAuditedClientMock.mockReturnValue({
		permission: { findMany: vi.fn().mockResolvedValue(PORTAL_PERMISSIONS) },
		userPermission: {
			findFirst: vi
				.fn()
				.mockResolvedValue(targetCurrentRole ? { permission: { name: targetCurrentRole } } : null),
		},
		$transaction: vi.fn(async (callback: (t: typeof tx) => unknown) => callback(tx)),
	} as never)
	return tx
}

const ctx = (permissions: string[], email = 'staff@inreach.org') => {
	const value = { session: { user: { permissions, email } } }
	return value as never
}

const baseInput = { userId: 'user_target000000000000000000' }

describe('toggleDataPortalAccess - privilege escalation guards', () => {
	it('blocks a Manager granting Admin (cannot assign higher than your own rank)', async () => {
		mockPrisma(null)
		await expect(
			toggleDataPortalAccess({
				ctx: ctx(['dataPortalManager']),
				input: { ...baseInput, action: 'allow', permissionId: 'dataPortalAdmin' },
			} as never)
		).rejects.toMatchObject({ code: 'FORBIDDEN' })
	})

	it('blocks a non-root internal Admin from granting root', async () => {
		mockPrisma(null)
		await expect(
			toggleDataPortalAccess({
				ctx: ctx(['dataPortalAdmin']),
				input: { ...baseInput, action: 'allow', permissionId: 'root' },
			} as never)
		).rejects.toMatchObject({ code: 'FORBIDDEN' })
	})

	it('allows a root, internal actor to grant root', async () => {
		const tx = mockPrisma(null)
		await toggleDataPortalAccess({
			ctx: ctx(['root']),
			input: { ...baseInput, action: 'allow', permissionId: 'root' },
		} as never)
		expect(tx.userPermission.upsert).toHaveBeenCalled()
	})

	it('blocks a non-root Admin from stripping root via an explicit deny', async () => {
		mockPrisma('root')
		await expect(
			toggleDataPortalAccess({
				ctx: ctx(['dataPortalAdmin']),
				input: { ...baseInput, action: 'deny' },
			} as never)
		).rejects.toMatchObject({ code: 'FORBIDDEN' })
	})

	it('blocks a non-root Admin from downgrading a root user to a lower tier via allow', async () => {
		mockPrisma('root')
		await expect(
			toggleDataPortalAccess({
				ctx: ctx(['dataPortalAdmin']),
				input: { ...baseInput, action: 'allow', permissionId: 'dataPortalManager' },
			} as never)
		).rejects.toMatchObject({ code: 'FORBIDDEN' })
	})

	it('allows a root, internal actor to demote another root user', async () => {
		const tx = mockPrisma('root')
		await toggleDataPortalAccess({
			ctx: ctx(['root']),
			input: { ...baseInput, action: 'deny' },
		} as never)
		expect(tx.userPermission.deleteMany).toHaveBeenCalled()
	})

	it('allows an Admin to grant Manager to a target with no current role', async () => {
		const tx = mockPrisma(null)
		await toggleDataPortalAccess({
			ctx: ctx(['dataPortalAdmin']),
			input: { ...baseInput, action: 'allow', permissionId: 'dataPortalManager' },
		} as never)
		expect(tx.userPermission.upsert).toHaveBeenCalled()
	})

	/**
	 * This procedure now allows Manager+ (not just Admin/Root) to call it at all - the following guard the same
	 * "can't touch anyone ranked above you" rule the Root-only checks above already enforced, generalized to
	 * the whole hierarchy. Before this, a non-root Admin denying access (or downgrading via allow) wasn't
	 * caught by check A at all, since it only ever looks at the role being newly _assigned_, never the target's
	 * existing one - the only thing stopping that was the Root-specific check.
	 */
	it('blocks a Manager from stripping an Admin via an explicit deny', async () => {
		mockPrisma('dataPortalAdmin')
		await expect(
			toggleDataPortalAccess({
				ctx: ctx(['dataPortalManager']),
				input: { ...baseInput, action: 'deny' },
			} as never)
		).rejects.toMatchObject({ code: 'FORBIDDEN' })
	})

	it('blocks a Manager from downgrading an Admin to Manager via allow', async () => {
		mockPrisma('dataPortalAdmin')
		await expect(
			toggleDataPortalAccess({
				ctx: ctx(['dataPortalManager']),
				input: { ...baseInput, action: 'allow', permissionId: 'dataPortalManager' },
			} as never)
		).rejects.toMatchObject({ code: 'FORBIDDEN' })
	})

	it('allows a Manager to grant Manager access to a target with no current role', async () => {
		const tx = mockPrisma(null)
		await toggleDataPortalAccess({
			ctx: ctx(['dataPortalManager']),
			input: { ...baseInput, action: 'allow', permissionId: 'dataPortalManager' },
		} as never)
		expect(tx.userPermission.upsert).toHaveBeenCalled()
	})

	it('allows a Manager to deny a peer Manager (equal rank is not "higher than your own")', async () => {
		const tx = mockPrisma('dataPortalManager')
		await toggleDataPortalAccess({
			ctx: ctx(['dataPortalManager']),
			input: { ...baseInput, action: 'deny' },
		} as never)
		expect(tx.userPermission.deleteMany).toHaveBeenCalled()
	})
})
