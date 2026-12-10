import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	prisma: { orgWebsite: { findUnique: vi.fn() } },
}))

const { prisma } = await import('@weareinreach/db')
const { default: forEditDrawer } = await import('./query.forEditDrawer.handler')

const findUniqueMock = vi.mocked(prisma.orgWebsite.findUnique)

describe('orgWebsite.forEditDrawer', () => {
	it('returns null when the website does not exist', async () => {
		findUniqueMock.mockResolvedValueOnce(null)

		const result = await forEditDrawer({ input: { id: 'orgWebsite_missing' } } as never)

		expect(result).toBeNull()
	})

	it('extracts the description text', async () => {
		findUniqueMock.mockResolvedValueOnce({
			id: 'orgWebsite_test',
			url: 'https://example.org',
			description: { tsKey: { text: 'Main site' } },
			locations: [],
		} as never)

		const result = await forEditDrawer({ input: { id: 'orgWebsite_test' } } as never)

		expect(result?.description).toBe('Main site')
	})

	/**
	 * Lets the edit drawer know whether this website is also linked to one or more locations (shared
	 * org+location contact info) - previously not fetched at all here, so the UI had no way to know without a
	 * separate query.
	 */
	it('requests the location-linkage field and passes it through', async () => {
		findUniqueMock.mockResolvedValueOnce({
			id: 'orgWebsite_test',
			url: 'https://example.org',
			description: null,
			locations: [{ orgLocationId: 'oloc_test', location: { name: 'Downtown Office' } }],
		} as never)

		const result = await forEditDrawer({ input: { id: 'orgWebsite_test' } } as never)

		const [{ include }] = findUniqueMock.mock.calls[0] as [{ include: { locations?: unknown } }]
		expect(include.locations).toEqual({
			select: { orgLocationId: true, location: { select: { name: true } } },
		})
		expect(result?.locations).toEqual([{ orgLocationId: 'oloc_test', location: { name: 'Downtown Office' } }])
	})
})
