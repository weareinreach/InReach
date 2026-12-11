import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: createServiceArea } = await import('./mutation.createServiceArea.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

describe('service.createServiceArea - handler', () => {
	it('creates the area and its country/district rows inside one transaction', async () => {
		const serviceAreaCreate = vi.fn().mockResolvedValue({ id: 'svca_test' })
		const serviceAreaCountryCreateMany = vi.fn().mockResolvedValue({ count: 2 })
		const serviceAreaDistCreateMany = vi.fn().mockResolvedValue({ count: 0 })
		getAuditedClientMock.mockReturnValue({
			$transaction: (cb: (tx: unknown) => unknown) =>
				cb({
					serviceArea: { create: serviceAreaCreate },
					serviceAreaCountry: { createMany: serviceAreaCountryCreateMany },
					serviceAreaDist: { createMany: serviceAreaDistCreateMany },
				}),
		} as never)

		const result = await createServiceArea({
			ctx,
			input: {
				serviceArea: { data: { id: 'svca_test', orgServiceId: 'osvc_test' } },
				serviceAreaCountry: [
					{ serviceAreaId: 'svca_test', countryId: 'usa' },
					{ serviceAreaId: 'svca_test', countryId: 'can' },
				],
				serviceAreaDist: undefined,
			},
		} as never)

		expect(serviceAreaCountryCreateMany).toHaveBeenCalledWith({
			data: [
				{ serviceAreaId: 'svca_test', countryId: 'usa' },
				{ serviceAreaId: 'svca_test', countryId: 'can' },
			],
			skipDuplicates: true,
		})
		expect(serviceAreaDistCreateMany).not.toHaveBeenCalled()
		expect(result).toEqual({ serviceArea: 'svca_test', serviceAreaCountry: 2, serviceAreaDist: 0 })
	})
})
