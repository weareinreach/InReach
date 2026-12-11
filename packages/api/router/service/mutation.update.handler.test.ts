import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: update } = await import('./mutation.update.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

describe('service.update - passthrough', () => {
	/**
	 * This handler is a bare passthrough to prisma.orgService.update - unlike service.upsert (the actual save
	 * path the UI calls), nothing in the codebase calls this procedure today, but it's still wired into the
	 * router and reachable by any client with the updateOrgService permission.
	 */
	it('forwards the parsed where/data straight to prisma.orgService.update', async () => {
		const orgServiceUpdate = vi.fn().mockResolvedValue({ id: 'osvc_test', published: true })
		getAuditedClientMock.mockReturnValue({ orgService: { update: orgServiceUpdate } } as never)

		const result = await update({
			ctx,
			input: { where: { id: 'osvc_test' }, data: { published: true } },
		} as never)

		expect(orgServiceUpdate).toHaveBeenCalledWith({ where: { id: 'osvc_test' }, data: { published: true } })
		expect(result).toEqual({ id: 'osvc_test', published: true })
	})
})
