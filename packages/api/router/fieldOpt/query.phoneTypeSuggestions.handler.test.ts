import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	prisma: { $queryRaw: vi.fn() },
	Prisma: { sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }) },
}))

const { prisma } = await import('@weareinreach/db')
const { default: phoneTypeSuggestions } = await import('./query.phoneTypeSuggestions.handler')

const queryRawMock = vi.mocked(prisma.$queryRaw)

describe('fieldOpt.phoneTypeSuggestions', () => {
	it('returns an empty array for a blank search without querying the database', async () => {
		const result = await phoneTypeSuggestions({ input: { search: '   ' } } as never)

		expect(result).toEqual([])
		expect(queryRawMock).not.toHaveBeenCalled()
	})

	it('merges existing-type and free-text matches, sorted by score', async () => {
		queryRawMock
			.mockResolvedValueOnce([{ id: 'phoneType_hotline', type: 'Hotline/Helpline', score: 0.33 }])
			.mockResolvedValueOnce([{ text: 'Warm Line', count: 5n, score: 0.58 }])

		const result = await phoneTypeSuggestions({ input: { search: 'Hotine' } } as never)

		expect(result).toEqual([
			{ kind: 'freeText', label: 'Warm Line', usageCount: 5, score: 0.58 },
			{ kind: 'existingType', id: 'phoneType_hotline', label: 'Hotline/Helpline', score: 0.33 },
		])
	})

	it('converts the bigint usage count to a plain number', async () => {
		queryRawMock
			.mockResolvedValueOnce([])
			.mockResolvedValueOnce([{ text: 'Office Warmline', count: 123n, score: 0.4 }])

		const result = await phoneTypeSuggestions({ input: { search: 'warmline' } } as never)

		expect(result).toEqual([{ kind: 'freeText', label: 'Office Warmline', usageCount: 123, score: 0.4 }])
		expect(typeof (result as { usageCount: unknown }[])[0]?.usageCount).toBe('number')
	})

	it('limits to the top 5 combined suggestions', async () => {
		const manyTypes = Array.from({ length: 5 }, (_, i) => ({
			id: `phoneType_${i}`,
			type: `Type ${i}`,
			score: 0.9 - i * 0.01,
		}))
		const manyFreeText = Array.from({ length: 5 }, (_, i) => ({
			text: `Text ${i}`,
			count: 1n,
			score: 0.8 - i * 0.01,
		}))
		queryRawMock.mockResolvedValueOnce(manyTypes).mockResolvedValueOnce(manyFreeText)

		const result = await phoneTypeSuggestions({ input: { search: 'test' } } as never)

		expect(result).toHaveLength(5)
	})
})
