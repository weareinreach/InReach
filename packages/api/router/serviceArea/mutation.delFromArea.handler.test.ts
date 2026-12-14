import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: delFromArea } = await import('./mutation.delFromArea.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

describe('serviceArea.delFromArea', () => {
	it('deletes the country row by its composite key', async () => {
		const serviceAreaCountryDelete = vi.fn().mockResolvedValue({})
		getAuditedClientMock.mockReturnValue({
			serviceAreaCountry: { delete: serviceAreaCountryDelete },
		} as never)

		const result = await delFromArea({
			ctx,
			input: { serviceAreaId: 'svca_test', countryId: 'ctry_test' },
		} as never)

		expect(serviceAreaCountryDelete).toHaveBeenCalledWith({
			where: { serviceAreaId_countryId: { serviceAreaId: 'svca_test', countryId: 'ctry_test' } },
		})
		expect(result).toEqual({ result: 'deleted' })
	})

	it('deletes the district row by its composite key', async () => {
		const serviceAreaDistDelete = vi.fn().mockResolvedValue({})
		getAuditedClientMock.mockReturnValue({ serviceAreaDist: { delete: serviceAreaDistDelete } } as never)

		const result = await delFromArea({
			ctx,
			input: { serviceAreaId: 'svca_test', govDistId: 'gdst_test' },
		} as never)

		expect(serviceAreaDistDelete).toHaveBeenCalledWith({
			where: { serviceAreaId_govDistId: { serviceAreaId: 'svca_test', govDistId: 'gdst_test' } },
		})
		expect(result).toEqual({ result: 'deleted' })
	})

	it('throws BAD_REQUEST when neither countryId nor govDistId is given', async () => {
		getAuditedClientMock.mockReturnValue({} as never)

		await expect(delFromArea({ ctx, input: { serviceAreaId: 'svca_test' } } as never)).rejects.toMatchObject({
			code: 'BAD_REQUEST',
		})
	})
})
