import dotenv from 'dotenv'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import path from 'node:path'

// Runs service.upsert against the real local Postgres + real Crowdin API (same setup as
// ../contactDescriptionClear.realdb.test.ts). `.env` isn't loaded by Vitest by default.
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') })

const { prisma, generateId } = await import('@weareinreach/db')
const { default: serviceUpsert } = await import('./mutation.upsert.handler')

/**
 * Editing an existing service's description failed outright ("Something went wrong saving this service")
 * whenever the DB's stored crowdinId no longer matched a real string on Crowdin's side (e.g. after an
 * orphan-cleanup pass there): `syncDatabaseStringIfChanged` tried to patch that id directly, Crowdin returned
 * 404, and the error propagated uncaught - the whole save aborted before any DB write happened, even though
 * the exact same brand-new-service case (no prior crowdinId) always worked fine.
 */
let orgId: string
let actorId: string
const createdServiceIds: string[] = []

beforeAll(async () => {
	const source = await prisma.source.findFirst({ select: { id: true } })
	const user = await prisma.user.findFirst({ select: { id: true } })
	if (!source || !user) {
		throw new Error('Fixture setup requires a seeded Source and a User')
	}
	actorId = user.id
	orgId = generateId('organization')
	await prisma.organization.create({
		data: {
			id: orgId,
			name: 'service.upsert realdb test org',
			slug: `test-org-${orgId.slice(-10).toLowerCase()}`,
			sourceId: source.id,
			published: true,
		},
	})
})

afterAll(async () => {
	await prisma.orgService.deleteMany({ where: { id: { in: createdServiceIds } } })
	await prisma.organization.deleteMany({ where: { id: orgId } })
})

const descriptionOf = async (serviceId: string) => {
	const row = await prisma.orgService.findUnique({
		where: { id: serviceId },
		select: {
			description: { select: { key: true, ns: true, tsKey: { select: { text: true, crowdinId: true } } } },
		},
	})
	return row?.description ?? null
}

const createService = async (name: string, description: string) => {
	const result = await serviceUpsert({
		ctx: { actorId, generateId },
		input: { organizationId: orgId, name, description },
	} as never)
	createdServiceIds.push(result.id)
	return result.id
}

describe('service.upsert - description persistence', () => {
	it('persists a brand-new description on create', async () => {
		const id = await createService('Test service - create', 'Original description')

		const saved = await descriptionOf(id)
		expect(saved?.tsKey.text).toBe('Original description')
	}, 20000)

	it('persists a genuinely new (not cleared) description when updating an existing service', async () => {
		const id = await createService('Test service - update', 'First version')

		await serviceUpsert({
			ctx: { actorId, generateId },
			input: {
				id,
				organizationId: orgId,
				name: 'Test service - update',
				description: 'Second version, changed',
			},
		} as never)

		const saved = await descriptionOf(id)
		expect(saved?.tsKey.text).toBe('Second version, changed')
	}, 20000)

	it('still saves the new description when the stored crowdinId no longer exists on Crowdin', async () => {
		const id = await createService('Test service - stale crowdinId', 'Before drift')

		const before = await descriptionOf(id)
		expect(before?.tsKey.crowdinId).toBeTypeOf('number')

		// Simulate the DB's stored crowdinId going stale (e.g. the string was deleted/recreated on
		// Crowdin's side without the DB being told) by pointing it at an id that can't exist there.
		await prisma.translationKey.update({
			where: { ns_key: { ns: before!.ns, key: before!.key } },
			data: { crowdinId: 999999999 },
		})

		await expect(
			serviceUpsert({
				ctx: { actorId, generateId },
				input: {
					id,
					organizationId: orgId,
					name: 'Test service - stale crowdinId',
					description: 'After drift, changed text',
				},
			} as never)
		).resolves.toBeDefined()

		const after = await descriptionOf(id)
		expect(after?.tsKey.text).toBe('After drift, changed text')
		expect(after?.tsKey.crowdinId).not.toBe(999999999)
	}, 20000)
})
