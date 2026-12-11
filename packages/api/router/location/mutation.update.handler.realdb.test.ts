import dotenv from 'dotenv'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import path from 'node:path'

// Runs location.update against the real local Postgres. `.env` isn't loaded by Vitest by default.
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') })

const { prisma, generateId } = await import('@weareinreach/db')
const { default: update } = await import('./mutation.update.handler')
const { ZUpdateSchema } = await import('./mutation.update.schema')

let orgId: string
let actorId: string
let countryId: string
const createdLocationIds: string[] = []

beforeAll(async () => {
	const source = await prisma.source.findFirstOrThrow({ select: { id: true } })
	const user = await prisma.user.findFirstOrThrow({ select: { id: true } })
	actorId = user.id
	const country = await prisma.country.findFirstOrThrow({ select: { id: true } })
	countryId = country.id

	orgId = generateId('organization')
	await prisma.organization.create({
		data: {
			id: orgId,
			name: 'location.update realdb test org',
			slug: `test-org-${orgId.slice(-10).toLowerCase()}`,
			sourceId: source.id,
			published: true,
		},
	})
})

afterAll(async () => {
	await prisma.orgLocation.deleteMany({ where: { id: { in: createdLocationIds } } })
	await prisma.organization.deleteMany({ where: { id: orgId } })
})

const makeLocation = async () => {
	const id = generateId('orgLocation')
	await prisma.orgLocation.create({
		data: {
			id,
			name: 'test location',
			city: 'Testville',
			country: { connect: { id: countryId } },
			addressVisibility: 'FULL',
			organization: { connect: { id: orgId } },
		},
	})
	createdLocationIds.push(id)
	return id
}

const runUpdate = async (id: string, data: Record<string, unknown>) => {
	const parsedInput = ZUpdateSchema.parse({ id, data })
	return update({ ctx: { actorId }, input: parsedInput } as never)
}

const accessibleAttrOf = async (locationId: string) =>
	prisma.attributeSupplement.findFirst({
		where: { locationId, attribute: { tag: 'wheelchair-accessible' } },
	})

describe('location.update - persistence', () => {
	it('persists plain scalar field changes', async () => {
		const id = await makeLocation()

		await runUpdate(id, { name: 'Renamed location', published: true })

		const saved = await prisma.orgLocation.findUniqueOrThrow({
			where: { id },
			select: { name: true, published: true },
		})
		expect(saved).toEqual({ name: 'Renamed location', published: true })
	}, 20000)
})

describe('location.update - accessibility attribute lifecycle', () => {
	it('creates a new supplement the first time accessibility is set', async () => {
		const id = await makeLocation()

		await runUpdate(id, { accessible: { boolean: true } })

		const supplement = await accessibleAttrOf(id)
		expect(supplement?.boolean).toBe(true)
	}, 20000)

	it('updates the existing supplement when toggling an already-set value', async () => {
		const id = await makeLocation()
		await runUpdate(id, { accessible: { boolean: true } })
		const created = await accessibleAttrOf(id)

		await runUpdate(id, { accessible: { boolean: false, supplementId: created?.id } })

		const updated = await accessibleAttrOf(id)
		expect(updated?.id).toBe(created?.id)
		expect(updated?.boolean).toBe(false)
	}, 20000)

	it('deletes the supplement when clearing an existing value', async () => {
		const id = await makeLocation()
		await runUpdate(id, { accessible: { boolean: true } })
		const created = await accessibleAttrOf(id)

		await runUpdate(id, { accessible: { boolean: null, supplementId: created?.id } })

		expect(await accessibleAttrOf(id)).toBeNull()
	}, 20000)

	/**
	 * Regression test: saving ANY edit from AddressDrawer on a location that had never had accessibility
	 * touched used to throw ("records ... are not connected") because the schema unconditionally tried to
	 * delete a supplement that never existed. This confirms the real end-to-end path (schema parse + handler +
	 * actual DB write) no-ops cleanly instead.
	 */
	it('does not throw when "clearing" accessibility on a location that never had it set', async () => {
		const id = await makeLocation()

		await expect(
			runUpdate(id, { name: 'unrelated edit', accessible: { boolean: null } })
		).resolves.toBeDefined()
		expect(await accessibleAttrOf(id)).toBeNull()
	}, 20000)
})

/**
 * Documents an accepted product decision (docs/testing-acceptance-criteria.md, point 10): this app has no
 * concurrency control of any kind on edits - no version check, no "this record changed since you loaded it"
 * warning. Two sessions editing the same location at the same time silently resolve last-write-wins, with the
 * earlier save's change gone and no error raised to either session. This is intentional, not a bug - the
 * decision was to accept it as-is rather than build conflict detection. This test exists so that behavior
 * stays visible and explicit; if it ever starts throwing or merging instead, that's a deliberate change this
 * test should be updated to reflect, not a silent regression.
 */
describe('location.update - concurrent edits (accepted behavior: last-write-wins)', () => {
	it('two sequential saves on the same location both succeed, and the second silently wins with no conflict error', async () => {
		const id = await makeLocation()

		// Two sessions that both loaded the location before either saved - modeled here as two
		// back-to-back calls, since nothing in the handler distinguishes "stale" from "fresh" anyway.
		const sessionAEdit = runUpdate(id, { name: 'Session A rename' })
		const sessionBEdit = runUpdate(id, { name: 'Session B rename' })

		await expect(sessionAEdit).resolves.toBeDefined()
		await expect(sessionBEdit).resolves.toBeDefined()

		const saved = await prisma.orgLocation.findUniqueOrThrow({ where: { id }, select: { name: true } })
		// Whichever write actually lands last in the database wins - there's no ordering guarantee between
		// the two calls above, so this asserts the real contract (one of the two edits silently wins, never
		// a merge of both and never an error) rather than a specific session's outcome.
		expect(['Session A rename', 'Session B rename']).toContain(saved.name)
	}, 20000)
})
