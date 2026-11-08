import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	prisma: {
		orgService: {
			findUniqueOrThrow: vi.fn().mockResolvedValue({
				id: 'osvc_test',
				services: [],
				serviceName: null,
				locations: [],
				attributes: [],
				hours: { _count: 0 },
				description: null,
			}),
		},
	},
}))

const { prisma } = await import('@weareinreach/db')
const { default: forServiceModal } = await import('./query.forServiceModal.handler')

const findUniqueOrThrowMock = vi.mocked(prisma.orgService.findUniqueOrThrow)

/**
 * Regression: the service's own published/deleted status was enough to pass the old check even when its
 * parent organization is unpublished or deleted - a hidden org's service still rendered a full service
 * modal.
 */
describe('service.forServiceModal - requires both the service and its parent organization to be published and non-deleted', () => {
	it('includes an organization filter alongside the service filter', async () => {
		await forServiceModal({ input: 'osvc_test' } as never)

		expect(findUniqueOrThrowMock).toHaveBeenCalledWith(
			expect.objectContaining({
				where: {
					id: 'osvc_test',
					published: true,
					deleted: false,
					organization: { published: true, deleted: false },
				},
			})
		)
	})
})
