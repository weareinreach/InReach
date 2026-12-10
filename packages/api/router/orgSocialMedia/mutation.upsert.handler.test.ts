import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
	generateId: vi.fn((prefix: string) => `${prefix}_generated`),
}))
vi.mock('~api/schemas/nestedOps', () => ({
	connectOne: vi.fn((id: string | undefined) => (id ? { connect: { id } } : undefined)),
	connectOneId: vi.fn((id: string | undefined) => (id ? { connect: { id } } : undefined)),
	connectOneIdRequired: vi.fn((id: string) => ({ connect: { id } })),
	connectOrDisconnectId: vi.fn((id: string | null | undefined) =>
		id === null ? { disconnect: true } : id === undefined ? undefined : { connect: { id } }
	),
	createOne: vi.fn(),
}))
// The real `social-links` library always either returns a string or throws - it never silently returns a
// non-string - so the handler's own hasNeededFields guard can't be exercised through its real behavior.
// Mocked here to simulate a hypothetical future library change (returns falsy without throwing), so this
// test exercises the explicit BAD_REQUEST guard directly rather than relying on the library's own exception.
vi.mock('social-links', () => ({
	default: vi.fn().mockImplementation(function SocialLinksMock(this: unknown) {
		Object.assign(this as object, {
			detectProfile: vi.fn().mockReturnValue(undefined),
			getProfileId: vi.fn().mockReturnValue(undefined),
		})
	}),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: upsert } = await import('./mutation.upsert.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

beforeEach(() => {
	vi.clearAllMocks()
})

describe('orgSocialMedia.upsert - create without a resolvable username', () => {
	/**
	 * A create submitted without url/username/serviceId previously fell through to the update branch using an
	 * id that was just generated and never persisted, surfacing a confusing "record not found" instead of a
	 * clear validation error. Fix: explicitly reject with BAD_REQUEST before that fallthrough.
	 */
	it('throws BAD_REQUEST instead of falling through to update', async () => {
		const create = vi.fn()
		const update = vi.fn()
		getAuditedClientMock.mockReturnValue({ orgSocialMedia: { create, update } } as never)

		await expect(
			upsert({
				ctx,
				input: { operation: 'create', url: 'https://example.org/user', serviceId: 'osvc_test' },
			} as never)
		).rejects.toMatchObject({ code: 'BAD_REQUEST' })

		expect(create).not.toHaveBeenCalled()
		expect(update).not.toHaveBeenCalled()
	})

	it('still creates normally when a username is explicitly supplied', async () => {
		const create = vi.fn().mockResolvedValue({ id: 'osm_generated' })
		getAuditedClientMock.mockReturnValue({ orgSocialMedia: { create, update: vi.fn() } } as never)

		const result = await upsert({
			ctx,
			input: {
				operation: 'create',
				url: 'https://example.org/user',
				username: 'someuser',
				serviceId: 'osvc_test',
			},
		} as never)

		expect(create).toHaveBeenCalledTimes(1)
		expect(result).toEqual({ id: 'osm_generated' })
	})
})

describe('orgSocialMedia.upsert - editing an existing entry', () => {
	/**
	 * Url/username/organizationId/serviceId were all destructured out of the input for the create branch and
	 * never added back for update - editing any of them on an existing entry silently never saved, the worst
	 * instance of this bug (5 fields dropped, not just 1).
	 */
	it('includes the new url and username in the update call', async () => {
		const update = vi.fn().mockResolvedValue({ id: 'osm_test' })
		getAuditedClientMock.mockReturnValue({
			orgSocialMedia: {
				create: vi.fn(),
				update,
				findUniqueOrThrow: vi.fn().mockResolvedValue({ orgLocationOnly: false }),
			},
		} as never)

		await upsert({
			ctx,
			input: { operation: 'update', id: 'osm_test', url: 'https://twitter.com/changed', username: 'changed' },
		} as never)

		expect(update).toHaveBeenCalledTimes(1)
		const [{ data }] = update.mock.calls[0] as [{ data: { url?: string; username?: string } }]
		expect(data.url).toBe('https://twitter.com/changed')
		expect(data.username).toBe('changed')
	})

	it('includes a changed organization/service connect in the update call', async () => {
		const update = vi.fn().mockResolvedValue({ id: 'osm_test' })
		getAuditedClientMock.mockReturnValue({
			orgSocialMedia: {
				create: vi.fn(),
				update,
				findUniqueOrThrow: vi.fn().mockResolvedValue({ orgLocationOnly: false }),
			},
		} as never)

		await upsert({
			ctx,
			input: { operation: 'update', id: 'osm_test', organizationId: 'orgn_test', serviceId: 'osvc_test' },
		} as never)

		const [{ data }] = update.mock.calls[0] as [
			{ data: { organization?: { connect: { id: string } }; service?: { connect: { id: string } } } },
		]
		expect(data.organization).toEqual({ connect: { id: 'orgn_test' } })
		expect(data.service).toEqual({ connect: { id: 'osvc_test' } })
	})
})

describe('orgSocialMedia.upsert - location-context enforcement', () => {
	it('rejects a location-context edit on an item that is not location-only', async () => {
		getAuditedClientMock.mockReturnValue({
			orgSocialMedia: { findUniqueOrThrow: vi.fn().mockResolvedValue({ orgLocationOnly: false }) },
		} as never)

		await expect(
			upsert({
				ctx,
				input: { operation: 'update', id: 'osm_test', username: 'changed', editContext: 'location' },
			} as never)
		).rejects.toMatchObject({ code: 'FORBIDDEN' })
	})

	it('allows a location-context edit on an item that is location-only', async () => {
		const update = vi.fn().mockResolvedValue({ id: 'osm_test' })
		getAuditedClientMock.mockReturnValue({
			orgSocialMedia: {
				create: vi.fn(),
				update,
				findUniqueOrThrow: vi.fn().mockResolvedValue({ orgLocationOnly: true }),
			},
		} as never)

		await upsert({
			ctx,
			input: { operation: 'update', id: 'osm_test', username: 'changed', editContext: 'location' },
		} as never)

		expect(update).toHaveBeenCalledTimes(1)
	})

	it('does not run the guard query at all for a create', async () => {
		const create = vi.fn().mockResolvedValue({ id: 'osm_generated' })
		const findUniqueOrThrow = vi.fn()
		getAuditedClientMock.mockReturnValue({ orgSocialMedia: { create, findUniqueOrThrow } } as never)

		await upsert({
			ctx,
			input: {
				operation: 'create',
				url: 'https://example.org/user',
				username: 'someuser',
				serviceId: 'osvc_test',
				editContext: 'location',
			},
		} as never)

		expect(findUniqueOrThrow).not.toHaveBeenCalled()
		expect(create).toHaveBeenCalledTimes(1)
	})
})
