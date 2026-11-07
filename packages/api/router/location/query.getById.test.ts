import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	prisma: { orgLocation: { findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'oloc_test' }) } },
}))

const { prisma } = await import('@weareinreach/db')
const { default: getById } = await import('./query.getById.handler')

const findUniqueOrThrowMock = vi.mocked(prisma.orgLocation.findUniqueOrThrow)

/**
 * Regression: the location's own published/deleted status was enough to pass the old check even when its
 * parent organization is unpublished or deleted - a hidden org's location was still fetchable in full by id.
 */
describe('location.getById - requires both the location and its parent organization to be published and non-deleted', () => {
	it('includes an organization filter alongside the location filter', async () => {
		await getById({ input: { id: 'oloc_test' }, ctx: {} } as never)

		expect(findUniqueOrThrowMock).toHaveBeenCalledWith(
			expect.objectContaining({
				where: {
					id: 'oloc_test',
					published: true,
					deleted: false,
					organization: { published: true, deleted: false },
				},
			})
		)
	})
})
