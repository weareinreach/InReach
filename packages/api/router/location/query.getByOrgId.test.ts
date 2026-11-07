import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	prisma: { orgLocation: { findMany: vi.fn().mockResolvedValue([{ id: 'oloc_test' }]) } },
}))

const { prisma } = await import('@weareinreach/db')
const { default: getByOrgId } = await import('./query.getByOrgId.handler')

const findManyMock = vi.mocked(prisma.orgLocation.findMany)

/**
 * Regression: the organization filter only matched on `id`, never on the organization's own published/deleted
 * status - locations belonging to a hidden org were still returned by org id.
 */
describe('location.getByOrgId - requires the organization to be published and non-deleted', () => {
	it('includes published/deleted in the organization filter', async () => {
		await getByOrgId({ input: { orgId: 'orgn_test' }, ctx: {} } as never)

		expect(findManyMock).toHaveBeenCalledWith(
			expect.objectContaining({
				where: expect.objectContaining({
					organization: { id: 'orgn_test', published: true, deleted: false },
				}),
			})
		)
	})
})
