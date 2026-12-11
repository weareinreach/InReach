import { beforeEach, describe, expect, it, vi } from 'vitest'

// `~api/lib/checkListOwnership` is deliberately left real (not mocked) - the whole point of these
// tests is whether the handler actually waits for and acts on what that function decides.
vi.mock('@weareinreach/db', () => ({
	prisma: { userSavedList: { findUniqueOrThrow: vi.fn(), findUnique: vi.fn() } },
	getAuditedClient: vi.fn(),
	// errorHandler.ts checks `error instanceof Prisma.PrismaClientKnownRequestError` - needs a real
	// class here (not just `{}`) or that check throws a TypeError instead of returning false.
	Prisma: { PrismaClientKnownRequestError: class PrismaClientKnownRequestError extends Error {} },
}))
vi.mock('~api/lib/nanoIdUrl', () => ({ nanoUrl: vi.fn(() => 'generated-slug') }))

const { prisma, getAuditedClient, Prisma } = await import('@weareinreach/db')
const { default: shareUrl } = await import('./mutation.shareUrl.handler')

const findListMock = vi.mocked(prisma.userSavedList.findUniqueOrThrow)
const findBySlugMock = vi.mocked(prisma.userSavedList.findUnique)
const updateMock = vi.fn()
const getAuditedClientMock = vi.mocked(getAuditedClient)

beforeEach(() => {
	findListMock.mockReset()
	findBySlugMock.mockReset().mockResolvedValue(null)
	updateMock.mockReset()
	getAuditedClientMock.mockReset().mockReturnValue({ userSavedList: { update: updateMock } } as never)
})

const ctx = { session: { user: { id: 'user_owner' } }, actorId: 'user_owner' }

describe('savedLists.shareUrl', () => {
	it('generates a share link for a list the caller owns', async () => {
		findListMock.mockResolvedValueOnce({ id: 'list_1', ownedById: 'user_owner' } as never)
		updateMock.mockResolvedValueOnce({ id: 'list_1', name: 'My List', sharedLinkKey: 'generated-slug' })

		const result = await shareUrl({ ctx, input: { id: 'list_1' } } as never)

		expect(result).toEqual({ id: 'list_1', name: 'My List', sharedLinkKey: 'generated-slug' })
	})

	/**
	 * Regression guard for a real, previously-shipped authorization bug that is now fixed:
	 * `mutation.shareUrl.handler.ts` used to call `checkListOwnership(...)`
	 * (packages/api/lib/checkListOwnership.ts, left un-mocked above so this exercises the real function)
	 * without `await`, so the handler moved on to `prisma.userSavedList.update(...)` regardless of what that
	 * check later decided - any logged-in user who knew (or guessed/enumerated) another user's saved-list id
	 * could generate a public share URL for that list. The handler now `await`s the check, which throws before
	 * `update()` is ever reached. This test exists to catch that bug if it ever comes back, not to document an
	 * open issue.
	 */
	it("7.5b: a non-owner should NOT be able to generate a share link for someone else's list", async () => {
		findListMock.mockResolvedValueOnce({ id: 'list_1', ownedById: 'someone-else' } as never)
		updateMock.mockResolvedValueOnce({
			id: 'list_1',
			name: "Someone Else's List",
			sharedLinkKey: 'generated-slug',
		})

		await expect(shareUrl({ ctx, input: { id: 'list_1' } } as never)).rejects.toThrow()
	})

	/**
	 * Confirms `checkListOwnership`'s `findUniqueOrThrow` miss (a raw Prisma P2025) now comes out through
	 * `handleError` as a clean `NOT_FOUND`, instead of bubbling up as an unhandled, unmapped Prisma error.
	 */
	it('a list id that does not exist surfaces as NOT_FOUND, not a raw Prisma error', async () => {
		// The mocked class above is a plain `class extends Error {}` - it doesn't actually assign `.code`
		// from the options object the way real Prisma errors do, so it's set explicitly here.
		const notFoundError = new Prisma.PrismaClientKnownRequestError(
			'An operation failed because it depends on one or more records that were required but not found.',
			{ code: 'P2025', clientVersion: 'test' }
		)
		;(notFoundError as unknown as { code: string }).code = 'P2025'
		findListMock.mockRejectedValueOnce(notFoundError)

		await expect(shareUrl({ ctx, input: { id: 'list_missing' } } as never)).rejects.toMatchObject({
			code: 'NOT_FOUND',
		})
	})
})
