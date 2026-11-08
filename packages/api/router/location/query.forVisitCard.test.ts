import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	Prisma: { PrismaClientKnownRequestError: class PrismaClientKnownRequestError extends Error {} },
	PrismaEnums: { AddressVisibility: { FULL: 'FULL', PARTIAL: 'PARTIAL', HIDDEN: 'HIDDEN' } },
	prisma: {
		orgLocation: {
			findUnique: vi.fn().mockResolvedValue({
				id: 'oloc_test',
				name: 'Test Location',
				street1: '123 Main St',
				street2: null,
				city: 'Springfield',
				postCode: '12345',
				country: { cca2: 'US' },
				govDist: { abbrev: 'IL', tsKey: 'gov.il', tsNs: 'gov-dist' },
				attributes: [],
				latitude: 1,
				longitude: 1,
				addressVisibility: 'FULL',
				hours: [],
			}),
		},
	},
}))

const { prisma } = await import('@weareinreach/db')
const { default: forVisitCard } = await import('./query.forVisitCard.handler')

const findUniqueMock = vi.mocked(prisma.orgLocation.findUnique)

/**
 * Regression: the location's own published/deleted status was enough to pass the old check even when its
 * parent organization is unpublished or deleted - a hidden org's location still rendered a visit card.
 */
describe('location.forVisitCard - requires both the location and its parent organization to be published and non-deleted', () => {
	it('includes an organization filter alongside the location filter', async () => {
		await forVisitCard({ input: 'oloc_test' } as never)

		expect(findUniqueMock).toHaveBeenCalledWith(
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
