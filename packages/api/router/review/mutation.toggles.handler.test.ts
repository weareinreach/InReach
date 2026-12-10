import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: deleteReview } = await import('./mutation.delete.handler')
const { default: unDelete } = await import('./mutation.unDelete.handler')
const { default: hide } = await import('./mutation.hide.handler')
const { default: unHide } = await import('./mutation.unHide.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

const mockUpdate = (resolved: unknown) => {
	const update = vi.fn().mockResolvedValue(resolved)
	getAuditedClientMock.mockReturnValue({ orgReview: { update } } as never)
	return update
}

describe('review - delete/unDelete/hide/unHide toggles', () => {
	it('delete sets deleted:true', async () => {
		const update = mockUpdate({ id: 'orvw_test', deleted: true })

		const result = await deleteReview({ ctx, input: { id: 'orvw_test' } } as never)

		expect(update).toHaveBeenCalledWith({
			where: { id: 'orvw_test' },
			data: { deleted: true },
			select: { id: true, deleted: true },
		})
		expect(result).toEqual({ id: 'orvw_test', deleted: true })
	})

	it('unDelete sets deleted:false', async () => {
		const update = mockUpdate({ id: 'orvw_test', deleted: false })

		await unDelete({ ctx, input: { id: 'orvw_test' } } as never)

		expect(update).toHaveBeenCalledWith({
			where: { id: 'orvw_test' },
			data: { deleted: false },
			select: { id: true, deleted: true },
		})
	})

	it('hide sets visible:false', async () => {
		const update = mockUpdate({ id: 'orvw_test', visible: false })

		await hide({ ctx, input: { id: 'orvw_test' } } as never)

		expect(update).toHaveBeenCalledWith({
			where: { id: 'orvw_test' },
			data: { visible: false },
			select: { id: true, visible: true },
		})
	})

	it('unHide sets visible:true', async () => {
		const update = mockUpdate({ id: 'orvw_test', visible: true })

		await unHide({ ctx, input: { id: 'orvw_test' } } as never)

		expect(update).toHaveBeenCalledWith({
			where: { id: 'orvw_test' },
			data: { visible: true },
			select: { id: true, visible: true },
		})
	})
})
