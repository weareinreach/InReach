import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: bulkDetachTags } = await import('./mutation.bulkDetachTags.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

describe('service.bulkDetachTags', () => {
	it('removes the tag from every listed service', async () => {
		const deleteMany = vi.fn().mockResolvedValue({ count: 3 })
		getAuditedClientMock.mockReturnValue({ orgServiceTag: { deleteMany } } as never)

		const result = await bulkDetachTags({
			ctx,
			input: { tagId: 'otag_test', serviceIds: ['osvc_a', 'osvc_b', 'osvc_c'] },
		} as never)

		expect(deleteMany).toHaveBeenCalledWith({
			where: { serviceId: { in: ['osvc_a', 'osvc_b', 'osvc_c'] }, tagId: 'otag_test' },
		})
		expect(result).toEqual({ removed: 3 })
	})
})
