import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))
vi.mock('@weareinreach/crowdin/api', () => ({
	buildContextUrl: vi.fn(() => 'https://example.com/context'),
	syncDatabaseStringIfChanged: vi.fn(),
}))
vi.mock('@weareinreach/util/logger', () => ({
	createLoggerInstance: () => ({ error: vi.fn() }),
}))

const { syncDatabaseStringIfChanged } = await import('@weareinreach/crowdin/api')
const { getAuditedClient } = await import('@weareinreach/db')
const { default: createAccessInstructions } = await import('./mutation.createAccessInstructions.handler')

const syncMock = vi.mocked(syncDatabaseStringIfChanged)
const getAuditedClientMock = vi.mocked(getAuditedClient)

const makePrisma = () => {
	const translationKeyCreate = vi.fn().mockResolvedValue({ key: 'k', ns: 'org-data' })
	const freeTextCreate = vi.fn().mockResolvedValue({ id: 'freeText_generated' })
	const attributeSupplementCreate = vi.fn().mockResolvedValue({ id: 'atts_generated' })
	getAuditedClientMock.mockReturnValue({
		organization: { findUniqueOrThrow: vi.fn().mockResolvedValue({ slug: 'test-org' }) },
		$transaction: (cb: (tx: unknown) => unknown) =>
			cb({
				translationKey: { create: translationKeyCreate },
				freeText: { create: freeTextCreate },
				attributeSupplement: { create: attributeSupplementCreate },
			}),
	} as never)
	return { translationKeyCreate, freeTextCreate, attributeSupplementCreate }
}

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never
const baseInput = {
	orgId: 'orgn_test',
	translationKey: { data: { key: 'orgn_test.attr.text', ns: 'org-data', text: 'Access instructions' } },
	freeText: { data: { id: 'freeText_generated', key: 'orgn_test.attr.text', ns: 'org-data' } },
	attributeSupplement: { data: { attributeId: 'attr_test', textId: 'freeText_generated' } },
}

beforeEach(() => {
	vi.clearAllMocks()
})

describe('service.createAccessInstructions - Crowdin failures must not block the database write', () => {
	/**
	 * Same bug shape as service.create: this handler called Crowdin's addSingleKey directly, unguarded - a
	 * Crowdin failure threw uncaught and aborted the whole creation before any DB row was written.
	 */
	it('still creates the DB rows when Crowdin sync throws', async () => {
		syncMock.mockRejectedValue(new Error('Crowdin unreachable'))
		const { translationKeyCreate, freeTextCreate, attributeSupplementCreate } = makePrisma()

		const result = await createAccessInstructions({ ctx, input: baseInput } as never)

		expect(translationKeyCreate).toHaveBeenCalledTimes(1)
		expect(freeTextCreate).toHaveBeenCalledTimes(1)
		expect(attributeSupplementCreate).toHaveBeenCalledTimes(1)
		expect(result.translationKey).toEqual({ key: 'k', ns: 'org-data' })
	})

	it('sets crowdinId on the translationKey create when Crowdin sync succeeds', async () => {
		syncMock.mockResolvedValue(54321)
		const { translationKeyCreate } = makePrisma()

		await createAccessInstructions({ ctx, input: baseInput } as never)

		const [callArgs] = translationKeyCreate.mock.calls[0] as [{ data: { crowdinId?: number } }]
		expect(callArgs.data.crowdinId).toBe(54321)
	})
})
