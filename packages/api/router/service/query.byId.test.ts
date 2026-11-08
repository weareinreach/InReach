import { describe, expect, it, vi } from 'vitest'

import { hiddenLocationReview } from './hiddenLocationReview.fixture'

vi.mock('@weareinreach/db', () => ({ prisma: { orgService: { findUniqueOrThrow: vi.fn() } } }))

const { prisma } = await import('@weareinreach/db')
const { default: byId } = await import('./query.byId.handler')

const findUniqueOrThrowMock = vi.mocked(prisma.orgService.findUniqueOrThrow)

/**
 * Regression: this nested reviews block used to select lcrCity/lcrGovDist/lcrCountry directly with no
 * field-visibility check at all - a reviewer who'd chosen to hide their location still had it returned here.
 */
describe('service.byId - redacts reviewer location per their own field-visibility preference', () => {
	it('nulls out location fields the reviewer chose to hide', async () => {
		findUniqueOrThrowMock.mockResolvedValue({
			id: 'osvc_test',
			serviceName: null,
			services: [],
			serviceAreas: [],
			hours: [],
			reviews: [hiddenLocationReview],
			attributes: [],
			phones: [],
			emails: [],
			locations: [],
			description: null,
		} as never)

		const result = await byId({ input: { id: 'osvc_test' } } as never)

		expect(result.reviews[0]?.lcrCity).toBeNull()
		expect(result.reviews[0]?.lcrGovDist).toBeNull()
		expect(result.reviews[0]?.lcrCountry).toBeNull()
		// Fields the reviewer did choose to show still come through.
		expect(result.reviews[0]?.user.name).toBe('Jane Doe')
	})
})

/**
 * Regression: the service's own published/deleted status was never checked - every nested relation (phones,
 * emails, locations) filtered on visibility, but the service record itself didn't, so an unpublished or
 * soft-deleted service's full details were fetchable by anyone who had its id. The service's own flags being
 * published was also enough to pass the old check even when its parent organization is unpublished or
 * deleted
 *
 * - A hidden org's service still leaked in full.
 */
describe('service.byId - only returns a published, non-deleted service with a published, non-deleted org', () => {
	it('includes published/deleted and an organization filter in the where clause', async () => {
		findUniqueOrThrowMock.mockResolvedValue({
			id: 'osvc_test',
			serviceName: null,
			services: [],
			serviceAreas: [],
			hours: [],
			reviews: [],
			attributes: [],
			phones: [],
			emails: [],
			locations: [],
			description: null,
		} as never)

		await byId({ input: { id: 'osvc_test' } } as never)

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
