import dotenv from 'dotenv'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import path from 'node:path'

// Runs organization.updateBasic against the real local Postgres + real Crowdin API (same setup as
// ../service/mutation.upsert.realdb.test.ts).  `.env` isn't loaded by Vitest by default.
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') })

const { prisma, generateId } = await import('@weareinreach/db')
const { default: updateBasic } = await import('./mutation.updateBasic.handler')

/**
 * `syncDatabaseStringIfChanged` is the same chokepoint that broke service-description saves
 * (`../service/mutation.upsert.realdb.test.ts`) whenever the DB's stored crowdinId no longer matched a real
 * string on Crowdin's side. Organization.updateBasic shares this exact call, so it carries the same risk -
 * this is the regression test that was missing for it.
 */
let actorId: string
const createdOrgIds: string[] = []

beforeAll(async () => {
	const source = await prisma.source.findFirst({ select: { id: true } })
	const user = await prisma.user.findFirst({ select: { id: true } })
	if (!source || !user) {
		throw new Error('Fixture setup requires a seeded Source and a User')
	}
	actorId = user.id
})

afterAll(async () => {
	await prisma.organization.deleteMany({ where: { id: { in: createdOrgIds } } })
})

const createOrg = async (name: string) => {
	const source = await prisma.source.findFirstOrThrow({ select: { id: true } })
	const id = generateId('organization')
	await prisma.organization.create({
		data: {
			id,
			name,
			slug: `test-org-${id.slice(-10).toLowerCase()}`,
			sourceId: source.id,
			published: true,
		},
	})
	createdOrgIds.push(id)
	return id
}

const descriptionOf = async (orgId: string) => {
	const row = await prisma.organization.findUnique({
		where: { id: orgId },
		select: {
			description: { select: { tsKey: { select: { key: true, ns: true, text: true, crowdinId: true } } } },
		},
	})
	return row?.description?.tsKey ?? null
}

describe('organization.updateBasic - description persistence', () => {
	it('persists a brand-new description on first save', async () => {
		const id = await createOrg('Test org - create description')

		await updateBasic({ ctx: { actorId }, input: { id, description: 'Original description' } } as never)

		const saved = await descriptionOf(id)
		expect(saved?.text).toBe('Original description')
	}, 20000)

	it('persists a genuinely new (not cleared) description when updating an existing org', async () => {
		const id = await createOrg('Test org - update description')
		await updateBasic({ ctx: { actorId }, input: { id, description: 'First version' } } as never)

		await updateBasic({
			ctx: { actorId },
			input: { id, description: 'Second version, changed' },
		} as never)

		const saved = await descriptionOf(id)
		expect(saved?.text).toBe('Second version, changed')
	}, 20000)

	it('still saves the new description when the stored crowdinId no longer exists on Crowdin', async () => {
		const id = await createOrg('Test org - stale crowdinId')
		await updateBasic({ ctx: { actorId }, input: { id, description: 'Before drift' } } as never)

		const before = await descriptionOf(id)
		expect(before?.crowdinId).toBeTypeOf('number')

		// Simulate the DB's stored crowdinId going stale (e.g. the string was deleted/recreated on
		// Crowdin's side without the DB being told) by pointing it at an id that can't exist there.
		await prisma.translationKey.update({
			where: { ns_key: { ns: before!.ns, key: before!.key } },
			data: { crowdinId: 999999999 },
		})

		await expect(
			updateBasic({
				ctx: { actorId },
				input: { id, description: 'After drift, changed text' },
			} as never)
		).resolves.toBeDefined()

		const after = await descriptionOf(id)
		expect(after?.text).toBe('After drift, changed text')
		expect(after?.crowdinId).not.toBe(999999999)
	}, 20000)
})
