import dotenv from 'dotenv'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import path from 'node:path'

// Runs toggleDataPortalAccess against the real local Postgres. `.env` isn't loaded by Vitest by default.
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') })

const { prisma, generateId } = await import('@weareinreach/db')
const { default: toggleDataPortalAccess } = await import('./mutation.toggleDataPortalAccess.handler')

let actorId: string
const createdUserIds: string[] = []

beforeAll(async () => {
	const actor = await prisma.user.findFirstOrThrow({ select: { id: true } })
	actorId = actor.id
})

afterAll(async () => {
	await prisma.userPermission.deleteMany({ where: { userId: { in: createdUserIds } } })
	await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } })
})

const makeTargetUser = async () => {
	const userType = await prisma.userType.findFirstOrThrow({ select: { id: true } })
	const id = generateId('user')
	await prisma.user.create({
		data: {
			id,
			name: 'realdb test target',
			email: `toggle-realdb-${id}@example.org`,
			userType: { connect: { id: userType.id } },
		},
	})
	createdUserIds.push(id)
	return id
}

const runToggle = (
	actor: string,
	perms: string[],
	targetId: string,
	input: { action: 'allow' | 'deny'; permissionId?: string }
) =>
	toggleDataPortalAccess({
		ctx: { actorId: actor, session: { user: { permissions: perms, email: 'staff@inreach.org' } } },
		input: { userId: targetId, ...input },
	} as never)

/**
 * Regression test for a real deadlock (confirmed 2026-12-11 by calling this handler directly against the real
 * DB and watching it hang indefinitely): the handler used to take an explicit `SELECT ... FOR UPDATE` lock on
 * the target's own User row, then run several audited writes (each of which opens its own nested transaction
 * under the hood, per packages/db/client/extensions/auditContext.ts) against UserPermission, which has a
 * foreign key back to User. A write on a different connection needing to verify that FK had to wait for the
 * same row lock the outer transaction was still holding, which was itself waiting on that write to finish - a
 * self-deadlock. The fix removed the row lock entirely rather than special-casing it: this handler now
 * reads-then-writes exactly like every other handler in the codebase, accepting the same last-write-wins
 * trade-off this app already makes for every other concurrent edit (no conflict detection), instead of being
 * the one handler with its own locking.
 */
describe('toggleDataPortalAccess - real DB', () => {
	it('persists a grant without hanging', async () => {
		const targetId = await makeTargetUser()

		const result = await runToggle(actorId, ['dataPortalManager'], targetId, {
			action: 'allow',
			permissionId: 'dataPortalManager',
		})

		expect(result).toMatchObject({ canAccessDataPortal: true, permissionName: 'dataPortalManager' })
		const row = await prisma.userPermission.findFirst({
			where: { userId: targetId, authorized: true },
			select: { permission: { select: { name: true } } },
		})
		expect(row?.permission.name).toBe('dataPortalManager')
	}, 10000)

	it('persists a deny (revoke) without hanging', async () => {
		const targetId = await makeTargetUser()
		await runToggle(actorId, ['dataPortalManager'], targetId, {
			action: 'allow',
			permissionId: 'dataPortalManager',
		})

		await runToggle(actorId, ['dataPortalManager'], targetId, { action: 'deny' })

		const row = await prisma.userPermission.findFirst({ where: { userId: targetId, authorized: true } })
		expect(row).toBeNull()
	}, 10000)
})
