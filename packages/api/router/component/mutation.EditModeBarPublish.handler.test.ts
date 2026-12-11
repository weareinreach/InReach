import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))
vi.mock('@weareinreach/db/enums/labels', () => ({
	ORG_UNPUBLISHED_REASON_LABELS: { NEW: 'New', UNRESPONSIVE: 'Unresponsive' },
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: EditModeBarPublish } = await import('./mutation.EditModeBarPublish.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const actorId = 'user_test000000000000000000'
const ctx = { actorId } as unknown as never

beforeEach(() => {
	vi.clearAllMocks()
})

describe('component.EditModeBarPublish - Organization (slug) branch', () => {
	it('clears unpublishedReason and leaves an auto-generated note when publishing', async () => {
		const organizationUpdate = vi.fn().mockResolvedValue({ id: 'orgn_test', published: true })
		const internalNoteCreate = vi.fn().mockResolvedValue({})
		getAuditedClientMock.mockReturnValue({
			$transaction: (cb: (tx: unknown) => unknown) =>
				cb({ organization: { update: organizationUpdate }, internalNote: { create: internalNoteCreate } }),
		} as never)

		const result = await EditModeBarPublish({
			ctx,
			input: { slug: 'test-org', published: true },
		} as never)

		expect(organizationUpdate).toHaveBeenCalledWith({
			where: { slug: 'test-org' },
			data: { published: true, unpublishedReason: null },
			select: { id: true, published: true },
		})
		expect(internalNoteCreate).toHaveBeenCalledWith({
			data: {
				text: 'Status updated to Published',
				organization: { connect: { id: 'orgn_test' } },
				user: { connect: { id: actorId } },
			},
		})
		expect(result).toEqual({ published: true })
	})

	it('sets unpublishedReason and leaves a mapped-label note when unpublishing with no note given', async () => {
		const organizationUpdate = vi.fn().mockResolvedValue({ id: 'orgn_test', published: false })
		const internalNoteCreate = vi.fn().mockResolvedValue({})
		getAuditedClientMock.mockReturnValue({
			$transaction: (cb: (tx: unknown) => unknown) =>
				cb({ organization: { update: organizationUpdate }, internalNote: { create: internalNoteCreate } }),
		} as never)

		await EditModeBarPublish({
			ctx,
			input: { slug: 'test-org', published: false, unpublishedReason: 'NEW' },
		} as never)

		expect(organizationUpdate).toHaveBeenCalledWith({
			where: { slug: 'test-org' },
			data: { published: false, unpublishedReason: 'NEW' },
			select: { id: true, published: true },
		})
		expect(internalNoteCreate).toHaveBeenCalledWith({
			data: {
				text: 'Status updated to New',
				organization: { connect: { id: 'orgn_test' } },
				user: { connect: { id: actorId } },
			},
		})
	})

	it('uses the user-provided note instead of the auto-generated fallback', async () => {
		const organizationUpdate = vi.fn().mockResolvedValue({ id: 'orgn_test', published: false })
		const internalNoteCreate = vi.fn().mockResolvedValue({})
		getAuditedClientMock.mockReturnValue({
			$transaction: (cb: (tx: unknown) => unknown) =>
				cb({ organization: { update: organizationUpdate }, internalNote: { create: internalNoteCreate } }),
		} as never)

		await EditModeBarPublish({
			ctx,
			input: { slug: 'test-org', published: false, unpublishedReason: 'NEW', note: 'Followed up by email' },
		} as never)

		const [callArgs] = internalNoteCreate.mock.calls[0] as [{ data: { text: string } }]
		expect(callArgs.data.text).toBe('Followed up by email')
	})

	it('falls back to the auto-generated note when a note is given but blank/whitespace-only', async () => {
		const organizationUpdate = vi.fn().mockResolvedValue({ id: 'orgn_test', published: true })
		const internalNoteCreate = vi.fn().mockResolvedValue({})
		getAuditedClientMock.mockReturnValue({
			$transaction: (cb: (tx: unknown) => unknown) =>
				cb({ organization: { update: organizationUpdate }, internalNote: { create: internalNoteCreate } }),
		} as never)

		await EditModeBarPublish({
			ctx,
			input: { slug: 'test-org', published: true, note: '   ' },
		} as never)

		const [callArgs] = internalNoteCreate.mock.calls[0] as [{ data: { text: string } }]
		expect(callArgs.data.text).toBe('Status updated to Published')
	})
})

describe('component.EditModeBarPublish - OrgLocation/OrgService branches', () => {
	it('toggles OrgLocation.published with a plain update and writes no InternalNote', async () => {
		const orgLocationUpdate = vi.fn().mockResolvedValue({ published: true })
		const internalNoteCreate = vi.fn()
		getAuditedClientMock.mockReturnValue({
			orgLocation: { update: orgLocationUpdate },
			internalNote: { create: internalNoteCreate },
		} as never)

		const result = await EditModeBarPublish({
			ctx,
			input: { orgLocationId: 'oloc_test', published: true },
		} as never)

		expect(orgLocationUpdate).toHaveBeenCalledWith({
			where: { id: 'oloc_test' },
			data: { published: true },
			select: { published: true },
		})
		expect(internalNoteCreate).not.toHaveBeenCalled()
		expect(result).toEqual({ published: true })
	})

	it('toggles OrgService.published with a plain update and writes no InternalNote', async () => {
		const orgServiceUpdate = vi.fn().mockResolvedValue({ published: false })
		const internalNoteCreate = vi.fn()
		getAuditedClientMock.mockReturnValue({
			orgService: { update: orgServiceUpdate },
			internalNote: { create: internalNoteCreate },
		} as never)

		const result = await EditModeBarPublish({
			ctx,
			input: { orgServiceId: 'osvc_test', published: false },
		} as never)

		expect(orgServiceUpdate).toHaveBeenCalledWith({
			where: { id: 'osvc_test' },
			data: { published: false },
			select: { published: true },
		})
		expect(internalNoteCreate).not.toHaveBeenCalled()
		expect(result).toEqual({ published: false })
	})
})
