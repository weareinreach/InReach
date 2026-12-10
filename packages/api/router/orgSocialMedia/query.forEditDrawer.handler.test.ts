import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	prisma: { orgSocialMedia: { findUnique: vi.fn() } },
}))

const { prisma } = await import('@weareinreach/db')
const { default: forEditDrawer } = await import('./query.forEditDrawer.handler')

const findUniqueMock = vi.mocked(prisma.orgSocialMedia.findUnique)

describe('orgSocialMedia.forEditDrawer', () => {
	it('returns null when the entry does not exist', async () => {
		findUniqueMock.mockResolvedValueOnce(null)

		const result = await forEditDrawer({ input: { id: 'osm_missing' } } as never)

		expect(result).toBeNull()
	})

	it('requests the location name alongside the location id', async () => {
		findUniqueMock.mockResolvedValueOnce({
			id: 'osm_test',
			username: 'someuser',
			url: 'https://twitter.com/someuser',
			deleted: false,
			published: true,
			serviceId: 'osvc_test',
			organizationId: 'orgn_test',
			locations: [{ orgLocationId: 'oloc_test', location: { name: 'Downtown Office' } }],
			orgLocationOnly: false,
			service: { id: 'smsv_test', name: 'Twitter', logoIcon: 'twitter' },
		} as never)

		const result = await forEditDrawer({ input: { id: 'osm_test' } } as never)

		const [{ select }] = findUniqueMock.mock.calls[0] as [{ select: { locations?: unknown } }]
		expect(select.locations).toEqual({
			select: { orgLocationId: true, location: { select: { name: true } } },
		})
		expect(result?.locations).toEqual([{ orgLocationId: 'oloc_test', location: { name: 'Downtown Office' } }])
	})
})
