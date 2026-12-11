import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	prisma: { userSavedList: { findUniqueOrThrow: vi.fn() } },
	getAuditedClient: vi.fn(),
	// errorHandler.ts checks `error instanceof Prisma.PrismaClientKnownRequestError` - needs a real
	// class here (not just `{}`) or that check throws a TypeError instead of returning false.
	Prisma: { PrismaClientKnownRequestError: class PrismaClientKnownRequestError extends Error {} },
}))

const { prisma, getAuditedClient, Prisma } = await import('@weareinreach/db')
const { default: unShareUrl } = await import('./mutation.unShareUrl.handler')

const findListMock = vi.mocked(prisma.userSavedList.findUniqueOrThrow)
const updateMock = vi.fn()
const getAuditedClientMock = vi.mocked(getAuditedClient)

beforeEach(() => {
	findListMock.mockReset()
	updateMock.mockReset()
	getAuditedClientMock.mockReset().mockReturnValue({ userSavedList: { update: updateMock } } as never)
})

const ctx = { session: { user: { id: 'user_owner' } }, actorId: 'user_owner' }

describe('savedLists.unShareUrl', () => {
	it('revokes the share link for a list the caller owns', async () => {
		findListMock.mockResolvedValueOnce({ id: 'list_1', ownedById: 'user_owner' } as never)
		updateMock.mockResolvedValueOnce({ id: 'list_1', name: 'My List', sharedLinkKey: null })

		const result = await unShareUrl({ ctx, input: { id: 'list_1' } } as never)

		expect(result).toEqual({ id: 'list_1', name: 'My List', sharedLinkKey: null })
	})

	/**
	 * Regression guard - same root cause and same fixed bug as mutation.shareUrl.handler.test.ts's 7.5b:
	 * `checkListOwnership(...)` used to be called without `await`, letting a non-owner revoke another user's
	 * active share link. The handler now `await`s the check, which throws before `update()` runs. This test
	 * exists to catch that bug if it ever comes back, not to document an open issue.
	 */
	it("7.5c: a non-owner should NOT be able to revoke someone else's share link", async () => {
		findListMock.mockResolvedValueOnce({ id: 'list_1', ownedById: 'someone-else' } as never)
		updateMock.mockResolvedValueOnce({ id: 'list_1', name: "Someone Else's List", sharedLinkKey: null })

		await expect(unShareUrl({ ctx, input: { id: 'list_1' } } as never)).rejects.toThrow()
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

		await expect(unShareUrl({ ctx, input: { id: 'list_missing' } } as never)).rejects.toMatchObject({
			code: 'NOT_FOUND',
		})
	})
})
