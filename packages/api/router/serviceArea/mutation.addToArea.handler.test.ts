import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
	generateId: vi.fn((prefix: string) => `${prefix}_generated`),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: addToArea } = await import('./mutation.addToArea.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

beforeEach(() => {
	vi.clearAllMocks()
})

describe('serviceArea.addToArea - creating a new ServiceArea', () => {
	it('creates a new ServiceArea scoped to an organization, then adds the country', async () => {
		const serviceAreaCreate = vi.fn().mockResolvedValue({ id: 'svca_generated' })
		const serviceAreaCountryCreate = vi.fn().mockResolvedValue({})
		getAuditedClientMock.mockReturnValue({
			serviceArea: { create: serviceAreaCreate },
			serviceAreaCountry: { create: serviceAreaCountryCreate },
		} as never)

		const result = await addToArea({
			ctx,
			input: { serviceArea: { organizationId: 'orgn_test' }, countryId: 'ctry_test' },
		} as never)

		expect(serviceAreaCreate).toHaveBeenCalledWith({
			data: { id: 'serviceArea_generated', organizationId: 'orgn_test' },
			select: { id: true },
		})
		expect(serviceAreaCountryCreate).toHaveBeenCalledWith({
			data: { serviceAreaId: 'svca_generated', countryId: 'ctry_test' },
		})
		expect(result).toEqual({ result: 'added' })
	})
})

describe('serviceArea.addToArea - adding to an existing ServiceArea', () => {
	it('reuses the given ServiceArea id and adds the district, without creating a new row', async () => {
		const serviceAreaCreate = vi.fn()
		const serviceAreaDistCreate = vi.fn().mockResolvedValue({})
		getAuditedClientMock.mockReturnValue({
			serviceArea: { create: serviceAreaCreate },
			serviceAreaDist: { create: serviceAreaDistCreate },
		} as never)

		const result = await addToArea({
			ctx,
			input: { serviceArea: 'svca_existing', govDistId: 'gdst_test' },
		} as never)

		expect(serviceAreaCreate).not.toHaveBeenCalled()
		expect(serviceAreaDistCreate).toHaveBeenCalledWith({
			data: { serviceAreaId: 'svca_existing', govDistId: 'gdst_test' },
		})
		expect(result).toEqual({ result: 'added' })
	})

	it('throws BAD_REQUEST when neither countryId nor govDistId is given', async () => {
		getAuditedClientMock.mockReturnValue({} as never)

		await expect(addToArea({ ctx, input: { serviceArea: 'svca_existing' } } as never)).rejects.toMatchObject({
			code: 'BAD_REQUEST',
		})
	})
})
