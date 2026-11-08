import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	isIdFor: (table: string, id: string) =>
		table === 'organization' ? id.startsWith('orgn_') : id.startsWith('oloc_'),
	prisma: {
		orgService: {
			findMany: vi.fn().mockResolvedValue([]),
		},
	},
}))

const { prisma } = await import('@weareinreach/db')
const { default: forServiceInfoCard } = await import('./query.forServiceInfoCard.handler')

const findManyMock = vi.mocked(prisma.orgService.findMany)

/**
 * Regression: `canSeeAll` was `isEditMode && ctx.session?.user` - true for ANY logged-in user at all, not
 * just staff (didn't even check for a permissions array, just that a session existed).
 */
describe('forServiceInfoCard - isEditMode only bypasses visibility for Data Portal staff', () => {
	it('ignores isEditMode for an anonymous caller (no session)', async () => {
		await forServiceInfoCard({
			ctx: { session: null },
			input: { parentId: 'orgn_test', isEditMode: true, remoteOnly: false },
		} as never)

		expect(findManyMock).toHaveBeenCalledWith(
			expect.objectContaining({ where: expect.objectContaining({ published: true, deleted: false }) })
		)
	})

	it('ignores isEditMode for a signed-in caller with no Data Portal permissions', async () => {
		await forServiceInfoCard({
			ctx: { session: { user: { permissions: [] } } },
			input: { parentId: 'orgn_test', isEditMode: true, remoteOnly: false },
		} as never)

		expect(findManyMock).toHaveBeenCalledWith(
			expect.objectContaining({ where: expect.objectContaining({ published: true, deleted: false }) })
		)
	})

	it('honors isEditMode for a staff caller with Data Portal access', async () => {
		await forServiceInfoCard({
			ctx: { session: { user: { permissions: ['dataPortalManager'] } } },
			input: { parentId: 'orgn_test', isEditMode: true, remoteOnly: false },
		} as never)

		const call = findManyMock.mock.calls.at(-1)?.[0]
		expect(call?.where).not.toHaveProperty('published')
	})
})

/**
 * Regression: when reached via a location id, only the location's own published/deleted flags were checked -
 * its parent organization's status was never checked, unlike the organization-id branch (which happens to
 * check the org's own status only because the org IS the id being matched there). A hidden org's location
 * could still surface its services through this branch.
 */
describe('forServiceInfoCard - the location-id branch also requires the parent organization to be published and non-deleted', () => {
	it('includes an organization filter nested under the location for an anonymous caller', async () => {
		await forServiceInfoCard({
			ctx: { session: null },
			input: { parentId: 'oloc_test', isEditMode: false, remoteOnly: false },
		} as never)

		const call = findManyMock.mock.calls.at(-1)?.[0] as {
			where: { locations: { some: { location: { organization: unknown } } } }
		}
		expect(call.where.locations.some.location.organization).toEqual({ published: true, deleted: false })
	})

	it('does not filter the location branch for a staff caller with Data Portal access', async () => {
		await forServiceInfoCard({
			ctx: { session: { user: { permissions: ['dataPortalManager'] } } },
			input: { parentId: 'oloc_test', isEditMode: true, remoteOnly: false },
		} as never)

		const call = findManyMock.mock.calls.at(-1)?.[0] as {
			where: { locations: { some: { location: Record<string, unknown> } } }
		}
		expect(call.where.locations.some.location).not.toHaveProperty('published')
		expect(call.where.locations.some.location).not.toHaveProperty('organization')
	})
})
