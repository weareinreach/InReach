import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: bulkAttachTags } = await import('./mutation.bulkAttachTags.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

describe('service.bulkAttachTags', () => {
	it('attaches the tag to every service and reports how many were already attached', async () => {
		const createMany = vi.fn().mockResolvedValue({ count: 2 })
		getAuditedClientMock.mockReturnValue({ orgServiceTag: { createMany } } as never)

		const result = await bulkAttachTags({
			ctx,
			input: { tagId: 'otag_test', serviceIds: ['osvc_a', 'osvc_b', 'osvc_c'] },
		} as never)

		expect(createMany).toHaveBeenCalledWith({
			data: [
				{ serviceId: 'osvc_a', tagId: 'otag_test' },
				{ serviceId: 'osvc_b', tagId: 'otag_test' },
				{ serviceId: 'osvc_c', tagId: 'otag_test' },
			],
			skipDuplicates: true,
		})
		expect(result).toEqual({ added: 2, alreadyHad: 1 })
	})
})
