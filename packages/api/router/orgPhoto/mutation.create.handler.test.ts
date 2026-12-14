import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: create } = await import('./mutation.create.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

describe('orgPhoto.create', () => {
	it('creates the photo with the parsed data', async () => {
		const orgPhotoCreate = vi.fn().mockResolvedValue({ id: 'ophoto_test' })
		getAuditedClientMock.mockReturnValue({ orgPhoto: { create: orgPhotoCreate } } as never)

		const input = { src: 'https://example.org/photo.jpg', published: true, orgLocationId: 'oloc_test' }
		const result = await create({ ctx, input } as never)

		expect(orgPhotoCreate).toHaveBeenCalledWith({ data: input, select: { id: true } })
		expect(result).toEqual({ id: 'ophoto_test' })
	})
})
