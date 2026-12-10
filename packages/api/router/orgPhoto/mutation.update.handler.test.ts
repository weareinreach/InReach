import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: update } = await import('./mutation.update.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

describe('orgPhoto.update', () => {
	it('forwards the parsed where/data straight to prisma.orgPhoto.update', async () => {
		const orgPhotoUpdate = vi.fn().mockResolvedValue({ id: 'ophoto_test', published: false })
		getAuditedClientMock.mockReturnValue({ orgPhoto: { update: orgPhotoUpdate } } as never)

		const result = await update({
			ctx,
			input: { where: { id: 'ophoto_test' }, data: { deleted: true } },
		} as never)

		expect(orgPhotoUpdate).toHaveBeenCalledWith({ where: { id: 'ophoto_test' }, data: { deleted: true } })
		expect(result).toEqual({ id: 'ophoto_test', published: false })
	})
})
