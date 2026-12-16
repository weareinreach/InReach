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

interface ActionInput {
	action: 'allow' | 'deny'
	permissionId?: string
}

describe('toggleDataPortalAccess - privilege escalation guards', () => {
	/**
	 * This procedure now allows Manager+ (not just Admin/Root) to call it at all - the Manager/Admin cases
	 * below guard the same "can't touch anyone ranked above you" rule the Root-only cases already enforce,
	 * generalized to the whole hierarchy. Before this, a non-root Admin denying access (or downgrading via
	 * allow) wasn't caught by check A at all, since it only ever looks at the role being newly _assigned_,
	 * never the target's existing one - the only thing stopping that was the Root-specific check.
	 */
	const forbiddenCases: {
		name: string
		actorPermissions: string[]
		targetCurrentRole: string | null
		input: ActionInput
	}[] = [
		{
			name: 'blocks a Manager granting Admin (cannot assign higher than your own rank)',
			actorPermissions: ['dataPortalManager'],
			targetCurrentRole: null,
			input: { action: 'allow', permissionId: 'dataPortalAdmin' },
		},
		{
			name: 'blocks a non-root internal Admin from granting root',
			actorPermissions: ['dataPortalAdmin'],
			targetCurrentRole: null,
			input: { action: 'allow', permissionId: 'root' },
		},
		{
			name: 'blocks a non-root Admin from stripping root via an explicit deny',
			actorPermissions: ['dataPortalAdmin'],
			targetCurrentRole: 'root',
			input: { action: 'deny' },
		},
		{
			name: 'blocks a non-root Admin from downgrading a root user to a lower tier via allow',
			actorPermissions: ['dataPortalAdmin'],
			targetCurrentRole: 'root',
			input: { action: 'allow', permissionId: 'dataPortalManager' },
		},
		{
			name: 'blocks a Manager from stripping an Admin via an explicit deny',
			actorPermissions: ['dataPortalManager'],
			targetCurrentRole: 'dataPortalAdmin',
			input: { action: 'deny' },
		},
		{
			name: 'blocks a Manager from downgrading an Admin to Manager via allow',
			actorPermissions: ['dataPortalManager'],
			targetCurrentRole: 'dataPortalAdmin',
			input: { action: 'allow', permissionId: 'dataPortalManager' },
		},
	]

	it.each(forbiddenCases)('$name', async ({ actorPermissions, targetCurrentRole, input }) => {
		mockPrisma(targetCurrentRole)
		await expect(
			toggleDataPortalAccess({
				ctx: ctx(actorPermissions),
				input: { ...baseInput, ...input },
			} as never)
		).rejects.toMatchObject({ code: 'FORBIDDEN' })
	})

	const allowedCases: {
		name: string
		actorPermissions: string[]
		targetCurrentRole: string | null
		input: ActionInput
		expectedCall: 'upsert' | 'deleteMany'
	}[] = [
		{
			name: 'allows a root, internal actor to grant root',
			actorPermissions: ['root'],
			targetCurrentRole: null,
			input: { action: 'allow', permissionId: 'root' },
			expectedCall: 'upsert',
		},
		{
			name: 'allows a root, internal actor to demote another root user',
			actorPermissions: ['root'],
			targetCurrentRole: 'root',
			input: { action: 'deny' },
			expectedCall: 'deleteMany',
		},
		{
			name: 'allows an Admin to grant Manager to a target with no current role',
			actorPermissions: ['dataPortalAdmin'],
			targetCurrentRole: null,
			input: { action: 'allow', permissionId: 'dataPortalManager' },
			expectedCall: 'upsert',
		},
		{
			name: 'allows a Manager to grant Manager access to a target with no current role',
			actorPermissions: ['dataPortalManager'],
			targetCurrentRole: null,
			input: { action: 'allow', permissionId: 'dataPortalManager' },
			expectedCall: 'upsert',
		},
		{
			name: 'allows a Manager to deny a peer Manager (equal rank is not "higher than your own")',
			actorPermissions: ['dataPortalManager'],
			targetCurrentRole: 'dataPortalManager',
			input: { action: 'deny' },
			expectedCall: 'deleteMany',
		},
	]

	it.each(allowedCases)('$name', async ({ actorPermissions, targetCurrentRole, input, expectedCall }) => {
		const tx = mockPrisma(targetCurrentRole)
		await toggleDataPortalAccess({
			ctx: ctx(actorPermissions),
			input: { ...baseInput, ...input },
		} as never)
		expect(tx.userPermission[expectedCall]).toHaveBeenCalled()
	})
})
