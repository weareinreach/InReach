import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: bulkDetachAttribute } = await import('./mutation.bulkDetachAttribute.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

describe('service.bulkDetachAttribute', () => {
	it('deletes the attribute supplement for every listed service', async () => {
		const deleteMany = vi.fn().mockResolvedValue({ count: 3 })
		getAuditedClientMock.mockReturnValue({ attributeSupplement: { deleteMany } } as never)

		const result = await bulkDetachAttribute({
			ctx,
			input: { attributeId: 'attr_test', serviceIds: ['osvc_a', 'osvc_b', 'osvc_c'] },
		} as never)

		expect(deleteMany).toHaveBeenCalledWith({
			where: { attributeId: 'attr_test', serviceId: { in: ['osvc_a', 'osvc_b', 'osvc_c'] } },
		})
		expect(result).toEqual({ removed: 3 })
	})
})
