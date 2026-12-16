import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: EditModeBarDelete } = await import('./mutation.EditModeBarDelete.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

beforeEach(() => {
	vi.clearAllMocks()
})

describe('component.EditModeBarDelete - deleting an organization cascades to its locations/services', () => {
	/**
	 * Deleting an organization used to only flip `deleted` on the Organization row itself - its OrgLocations
	 * and OrgServices stayed independently "live". Fix: cascade `deleted: true` to both, inside the same
	 * transaction, but only forward (deleting), never on restore - a location/service may have been deleted
	 * separately for its own reason before the org was.
	 */
	it('cascades deleted:true to locations and services when deleting an org', async () => {
		const organizationUpdate = vi.fn().mockResolvedValue({ id: 'orgn_test', deleted: true })
		const orgLocationUpdateMany = vi.fn().mockResolvedValue({ count: 2 })
		const orgServiceUpdateMany = vi.fn().mockResolvedValue({ count: 3 })
		getAuditedClientMock.mockReturnValue({
			$transaction: (cb: (tx: unknown) => unknown) =>
				cb({
					organization: { update: organizationUpdate },
					orgLocation: { updateMany: orgLocationUpdateMany },
					orgService: { updateMany: orgServiceUpdateMany },
				}),
		} as never)

		const result = await EditModeBarDelete({ ctx, input: { slug: 'test-org', deleted: true } } as never)

		expect(orgLocationUpdateMany).toHaveBeenCalledWith({
			where: { orgId: 'orgn_test' },
			data: { deleted: true },
		})
		expect(orgServiceUpdateMany).toHaveBeenCalledWith({
			where: { organizationId: 'orgn_test' },
			data: { deleted: true },
		})
		expect(result).toEqual({ deleted: true })
	})

	it('does not cascade restore (deleted:false) to locations/services', async () => {
		const organizationUpdate = vi.fn().mockResolvedValue({ id: 'orgn_test', deleted: false })
		const orgLocationUpdateMany = vi.fn()
		const orgServiceUpdateMany = vi.fn()
		getAuditedClientMock.mockReturnValue({
			$transaction: (cb: (tx: unknown) => unknown) =>
				cb({
					organization: { update: organizationUpdate },
					orgLocation: { updateMany: orgLocationUpdateMany },
					orgService: { updateMany: orgServiceUpdateMany },
				}),
		} as never)

		await EditModeBarDelete({ ctx, input: { slug: 'test-org', deleted: false } } as never)

		expect(orgLocationUpdateMany).not.toHaveBeenCalled()
		expect(orgServiceUpdateMany).not.toHaveBeenCalled()
	})

	it('does not cascade at all for a location-level or service-level delete', async () => {
		const orgLocationUpdate = vi.fn().mockResolvedValue({ deleted: true })
		getAuditedClientMock.mockReturnValue({
			orgLocation: { update: orgLocationUpdate },
		} as never)

		const result = await EditModeBarDelete({
			ctx,
			input: { orgLocationId: 'oloc_test', deleted: true },
		} as never)

		expect(orgLocationUpdate).toHaveBeenCalledWith({
			where: { id: 'oloc_test' },
			data: { deleted: true },
			select: { deleted: true },
		})
		expect(result).toEqual({ deleted: true })
	})
})
