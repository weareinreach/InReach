import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: update } = await import('./mutation.update.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

const makePrisma = () => {
	const serviceAreaDistCreateMany = vi.fn().mockResolvedValue({ count: 0 })
	const serviceAreaDistDeleteMany = vi.fn().mockResolvedValue({ count: 0 })
	const serviceAreaCountryCreateMany = vi.fn().mockResolvedValue({ count: 0 })
	const serviceAreaCountryDeleteMany = vi.fn().mockResolvedValue({ count: 0 })
	getAuditedClientMock.mockReturnValue({
		$transaction: (cb: (tx: unknown) => unknown) =>
			cb({
				serviceAreaDist: { createMany: serviceAreaDistCreateMany, deleteMany: serviceAreaDistDeleteMany },
				serviceAreaCountry: {
					createMany: serviceAreaCountryCreateMany,
					deleteMany: serviceAreaCountryDeleteMany,
				},
			}),
	} as never)
	return {
		serviceAreaDistCreateMany,
		serviceAreaDistDeleteMany,
		serviceAreaCountryCreateMany,
		serviceAreaCountryDeleteMany,
	}
}

describe('serviceArea.update - syncing countries/districts', () => {
	it('creates and deletes only what is given, leaving the other side untouched', async () => {
		const mocks = makePrisma()
		mocks.serviceAreaCountryCreateMany.mockResolvedValue({ count: 2 })
		mocks.serviceAreaDistDeleteMany.mockResolvedValue({ count: 1 })

		const result = await update({
			ctx,
			input: {
				id: 'svca_test',
				districts: { createdVals: null, deletedVals: ['gdst_old'] },
				countries: { createdVals: ['ctry_a', 'ctry_b'], deletedVals: null },
			},
		} as never)

		expect(mocks.serviceAreaCountryCreateMany).toHaveBeenCalledWith({
			data: [
				{ serviceAreaId: 'svca_test', countryId: 'ctry_a' },
				{ serviceAreaId: 'svca_test', countryId: 'ctry_b' },
			],
			skipDuplicates: true,
		})
		expect(mocks.serviceAreaDistDeleteMany).toHaveBeenCalledWith({
			where: { serviceAreaId: 'svca_test', govDistId: { in: ['gdst_old'] } },
		})
		expect(mocks.serviceAreaDistCreateMany).not.toHaveBeenCalled()
		expect(mocks.serviceAreaCountryDeleteMany).not.toHaveBeenCalled()
		expect(result).toEqual({
			countries: { created: 2, deleted: 0 },
			districts: { created: 0, deleted: 1 },
		})
	})

	it('does nothing when every list is null', async () => {
		const mocks = makePrisma()

		const result = await update({
			ctx,
			input: {
				id: 'svca_test',
				districts: { createdVals: null, deletedVals: null },
				countries: { createdVals: null, deletedVals: null },
			},
		} as never)

		expect(mocks.serviceAreaDistCreateMany).not.toHaveBeenCalled()
		expect(mocks.serviceAreaDistDeleteMany).not.toHaveBeenCalled()
		expect(mocks.serviceAreaCountryCreateMany).not.toHaveBeenCalled()
		expect(mocks.serviceAreaCountryDeleteMany).not.toHaveBeenCalled()
		expect(result).toEqual({
			countries: { created: 0, deleted: 0 },
			districts: { created: 0, deleted: 0 },
		})
	})
})
