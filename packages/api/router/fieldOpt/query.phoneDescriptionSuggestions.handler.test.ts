import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	prisma: { $queryRaw: vi.fn() },
	Prisma: { sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }) },
}))

const { prisma } = await import('@weareinreach/db')
const { default: phoneDescriptionSuggestions } = await import('./query.phoneDescriptionSuggestions.handler')

const queryRawMock = vi.mocked(prisma.$queryRaw)

describe('fieldOpt.phoneDescriptionSuggestions', () => {
	it('returns an empty array for a blank search without querying the database', async () => {
		const result = await phoneDescriptionSuggestions({ input: { search: '   ' } } as never)

		expect(result).toEqual([])
		expect(queryRawMock).not.toHaveBeenCalled()
	})

	it('returns matches sorted by score, with the bigint usage count converted to a plain number', async () => {
		queryRawMock.mockResolvedValueOnce([
			{ text: 'available from noon - 4pm M-F', count: 7n, score: 0.62 },
			{ text: 'available 9am - 5pm M-F', count: 2n, score: 0.41 },
		])

		const result = await phoneDescriptionSuggestions({ input: { search: 'available noon 4pm' } } as never)

		expect(result).toEqual([
			{ label: 'available from noon - 4pm M-F', usageCount: 7, score: 0.62 },
			{ label: 'available 9am - 5pm M-F', usageCount: 2, score: 0.41 },
		])
		expect(typeof result[0]?.usageCount).toBe('number')
	})

	it('limits to the top 5 suggestions', async () => {
		const many = Array.from({ length: 5 }, (_, i) => ({
			text: `Description ${i}`,
			count: 1n,
			score: 0.9 - i * 0.01,
		}))
		queryRawMock.mockResolvedValueOnce(many)

		const result = await phoneDescriptionSuggestions({ input: { search: 'description' } } as never)

		expect(result).toHaveLength(5)
	})
})
