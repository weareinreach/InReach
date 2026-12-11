import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	prisma: { orgEmail: { findUnique: vi.fn() } },
}))

const { prisma } = await import('@weareinreach/db')
const { default: forEditDrawer } = await import('./query.forEditDrawer.handler')

const findUniqueMock = vi.mocked(prisma.orgEmail.findUnique)

describe('orgEmail.forEditDrawer', () => {
	it('returns null when the email does not exist', async () => {
		findUniqueMock.mockResolvedValueOnce(null)

		const result = await forEditDrawer({ input: { id: 'orgEmail_missing' } } as never)

		expect(result).toBeNull()
	})

	it('maps a null description to null rather than an empty object', async () => {
		findUniqueMock.mockResolvedValueOnce({
			id: 'orgEmail_test',
			deleted: false,
			description: null,
			descriptionId: null,
			email: 'test@example.org',
			firstName: null,
			lastName: null,
			locationOnly: false,
			locations: [],
			primary: false,
			published: true,
			serviceOnly: false,
			titleId: null,
		} as never)

		const result = await forEditDrawer({ input: { id: 'orgEmail_test' } } as never)

		expect(result?.description).toBeNull()
	})

	it('extracts the description text when one exists', async () => {
		findUniqueMock.mockResolvedValueOnce({
			id: 'orgEmail_test',
			deleted: false,
			description: { tsKey: { text: 'Billing contact', key: 'orgEmail.desc', ns: 'org-data' } },
			descriptionId: 'freeText_1',
			email: 'test@example.org',
			firstName: null,
			lastName: null,
			locationOnly: false,
			locations: [],
			primary: false,
			published: true,
			serviceOnly: false,
			titleId: null,
		} as never)

		const result = await forEditDrawer({ input: { id: 'orgEmail_test' } } as never)

		expect(result?.description).toBe('Billing contact')
	})

	/**
	 * Lets the edit drawer know whether this email is also linked to one or more locations (shared org+location
	 * contact info) - previously not fetched at all here, so the UI had no way to know without a separate
	 * query.
	 */
	it('requests the location-linkage field and passes it through', async () => {
		findUniqueMock.mockResolvedValueOnce({
			id: 'orgEmail_test',
			deleted: false,
			description: null,
			descriptionId: null,
			email: 'test@example.org',
			firstName: null,
			lastName: null,
			locationOnly: false,
			locations: [{ orgLocationId: 'oloc_test', location: { name: 'Downtown Office' } }],
			primary: false,
			published: true,
			serviceOnly: false,
			titleId: null,
		} as never)

		const result = await forEditDrawer({ input: { id: 'orgEmail_test' } } as never)

		const [{ select }] = findUniqueMock.mock.calls[0] as [{ select: { locations?: unknown } }]
		expect(select.locations).toEqual({
			select: { orgLocationId: true, location: { select: { name: true } } },
		})
		expect(result?.locations).toEqual([{ orgLocationId: 'oloc_test', location: { name: 'Downtown Office' } }])
	})
})
