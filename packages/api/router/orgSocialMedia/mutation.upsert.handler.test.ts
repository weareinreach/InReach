import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
	generateId: vi.fn((prefix: string) => `${prefix}_generated`),
}))
vi.mock('~api/schemas/nestedOps', () => ({
	connectOne: vi.fn(),
	connectOneIdRequired: vi.fn(),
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
