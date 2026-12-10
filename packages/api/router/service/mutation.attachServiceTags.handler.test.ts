import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: attachServiceTags } = await import('./mutation.attachServiceTags.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

describe('service.attachServiceTags', () => {
	it('creates the (serviceId, tagId) rows, skipping duplicates', async () => {
		const createMany = vi.fn().mockResolvedValue({ count: 2 })
		getAuditedClientMock.mockReturnValue({ orgServiceTag: { createMany } } as never)

		const input = [
			{ serviceId: 'osvc_a', tagId: 'otag_1' },
			{ serviceId: 'osvc_a', tagId: 'otag_2' },
		]
		const result = await attachServiceTags({ ctx, input } as never)

		expect(createMany).toHaveBeenCalledWith({ data: input, skipDuplicates: true })
		expect(result).toEqual({ count: 2 })
	})
})
