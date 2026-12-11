import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: create } = await import('./mutation.create.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const actorId = 'user_test000000000000000000'
const ctx = { actorId } as unknown as never

describe('internalNote.create - handler', () => {
	it('creates the note with the submitted data plus the actor as userId', async () => {
		const internalNoteCreate = vi.fn().mockResolvedValue({ id: 'intn_test' })
		getAuditedClientMock.mockReturnValue({ internalNote: { create: internalNoteCreate } } as never)

		const result = await create({
			ctx,
			input: { data: { id: 'intn_test', text: 'note text', organizationId: 'orgn_test' } },
		} as never)

		expect(internalNoteCreate).toHaveBeenCalledWith({
			data: { id: 'intn_test', text: 'note text', organizationId: 'orgn_test', userId: actorId },
		})
		expect(result).toEqual({ id: 'intn_test' })
	})
})
