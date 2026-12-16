import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
	generateNestedFreeText: vi.fn(({ text }: { text: string }) => ({
		create: { tsKey: { create: { key: 'attSupp.k', text, namespace: {} } } },
	})),
}))
vi.mock('@weareinreach/crowdin/api', () => ({
	addSingleKeyFromNestedFreetextCreate: vi.fn(),
	buildContextUrl: vi.fn(() => 'https://example.com/context'),
}))
vi.mock('@weareinreach/util/logger', () => ({
	createLoggerInstance: () => ({ error: vi.fn() }),
}))
vi.mock('~api/schemas/nestedOps', () => ({
	connectOneId: vi.fn((id: string | undefined) => (id ? { connect: { id } } : undefined)),
	connectOneIdRequired: vi.fn((id: string) => ({ connect: { id } })),
}))

const { addSingleKeyFromNestedFreetextCreate } = await import('@weareinreach/crowdin/api')
const { getAuditedClient } = await import('@weareinreach/db')
const { default: attachAttribute } = await import('./mutation.attachAttribute.handler')

const addSingleKeyMock = vi.mocked(addSingleKeyFromNestedFreetextCreate)
const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

const makePrisma = () => {
	const findUniqueOrThrow = vi.fn().mockResolvedValue({ id: 'orgn_test', slug: 'test-org' })
	const findFirstOrThrow = vi.fn().mockResolvedValue({ id: 'orgn_test', slug: 'test-org' })
	const attributeSupplementCreate = vi.fn().mockResolvedValue({ id: 'atts_test' })
	getAuditedClientMock.mockReturnValue({
		organization: { findUniqueOrThrow, findFirstOrThrow },
		$transaction: (cb: (tx: unknown) => unknown) =>
			cb({ attributeSupplement: { create: attributeSupplementCreate } }),
	} as never)
	return { findUniqueOrThrow, findFirstOrThrow, attributeSupplementCreate }
}

const baseInput = { id: 'atts_test', attributeId: 'attr_test', organizationId: 'orgn_test' }

beforeEach(() => {
	vi.clearAllMocks()
})

describe('organization.attachAttribute - Crowdin failures must not block attaching the attribute', () => {
	/**
	 * This Crowdin call used to be unguarded - a Crowdin hiccup while attaching a text-valued attribute (e.g.
	 * from the Data Portal's Attributes modal or ServiceEditDrawer) threw uncaught and aborted the whole attach
	 * before any DB write happened, same bug class as the SQSH fix.
	 */
	it('still creates the attribute supplement when Crowdin sync throws', async () => {
		addSingleKeyMock.mockRejectedValue(new Error('Crowdin unreachable'))
		const { attributeSupplementCreate } = makePrisma()

		const result = await attachAttribute({ ctx, input: { ...baseInput, text: 'some text' } } as never)

		expect(attributeSupplementCreate).toHaveBeenCalledTimes(1)
		expect(result).toEqual({ id: 'atts_test' })
	})

	it('sets crowdinId on the freeText create payload when Crowdin sync succeeds', async () => {
		addSingleKeyMock.mockResolvedValue({ id: 555 } as never)
		const { attributeSupplementCreate } = makePrisma()

		await attachAttribute({ ctx, input: { ...baseInput, text: 'some text' } } as never)

		const [callArgs] = attributeSupplementCreate.mock.calls[0] as [
			{ data: { text: { create: { tsKey: { create: { crowdinId?: number } } } } } },
		]
		expect(callArgs.data.text.create.tsKey.create.crowdinId).toBe(555)
	})
})

describe('organization.attachAttribute - resolving the owning organization', () => {
	it('looks up the organization directly when organizationId is given', async () => {
		const { findUniqueOrThrow, findFirstOrThrow } = makePrisma()

		await attachAttribute({ ctx, input: baseInput } as never)

		expect(findUniqueOrThrow).toHaveBeenCalledWith({
			where: { id: 'orgn_test' },
			select: { id: true, slug: true },
		})
		expect(findFirstOrThrow).not.toHaveBeenCalled()
	})

	it('derives the organization from locationId/serviceId when organizationId is not given', async () => {
		const { findUniqueOrThrow, findFirstOrThrow } = makePrisma()

		await attachAttribute({
			ctx,
			input: { id: 'atts_test', attributeId: 'attr_test', locationId: 'oloc_test' },
		} as never)

		expect(findUniqueOrThrow).not.toHaveBeenCalled()
		expect(findFirstOrThrow).toHaveBeenCalledWith({
			where: { OR: [{ locations: { some: { id: 'oloc_test' } } }] },
			select: { id: true, slug: true },
		})
	})

	/**
	 * Regression coverage: a brand-new, not-yet-saved service's attachAttribute call has neither a real
	 * `locationId` nor a `serviceId` that exists yet. Before this fix, Prisma treats `{ id: undefined }` in a
	 * nested filter as "no constraint" rather than "match nothing," so the lookup silently matched _any_ org
	 * with at least one location instead of failing - a real data-integrity risk, not just a vague error. (The
	 * UI's own gate against reaching this case at all is fixed separately, in ServiceEditDrawer - this is the
	 * server-side backstop for if it's ever reached anyway.)
	 */
	it('throws NOT_FOUND instead of matching an arbitrary org when neither locationId nor serviceId resolves to anything', async () => {
		const { findUniqueOrThrow, findFirstOrThrow } = makePrisma()

		await expect(
			attachAttribute({ ctx, input: { id: 'atts_test', attributeId: 'attr_test' } } as never)
		).rejects.toThrow('attachAttribute requires a valid organizationId, locationId, or serviceId')

		expect(findUniqueOrThrow).not.toHaveBeenCalled()
		expect(findFirstOrThrow).not.toHaveBeenCalled()
	})
})

describe('organization.attachAttribute - no-text attribute (boolean/data only)', () => {
	it('skips Crowdin and the freeText create entirely when there is no text', async () => {
		const { attributeSupplementCreate } = makePrisma()

		await attachAttribute({ ctx, input: { ...baseInput, boolean: true } } as never)

		expect(addSingleKeyMock).not.toHaveBeenCalled()
		const [callArgs] = attributeSupplementCreate.mock.calls[0] as [{ data: { text?: unknown } }]
		expect(callArgs.data.text).toBeUndefined()
	})
})
