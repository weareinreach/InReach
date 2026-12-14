import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))
vi.mock('@weareinreach/crowdin/api', () => ({
	addSingleKey: vi.fn(),
	buildContextUrl: vi.fn(() => 'https://example.com/context'),
}))
vi.mock('@weareinreach/util/logger', () => ({
	createLoggerInstance: () => ({ error: vi.fn() }),
}))

const { addSingleKey } = await import('@weareinreach/crowdin/api')
const { getAuditedClient } = await import('@weareinreach/db')
const { default: attachServiceAttribute } = await import('./mutation.attachServiceAttribute.handler')

const addSingleKeyMock = vi.mocked(addSingleKey)
const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

const makePrisma = () => {
	const translationKeyCreate = vi.fn().mockResolvedValue({ id: 'tk_test' })
	const freeTextCreate = vi.fn().mockResolvedValue({ id: 'ftxt_test' })
	const attributeSupplementCreate = vi.fn().mockResolvedValue({ id: 'atts_test' })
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

const baseInput = {
	orgId: 'orgn_test',
	attributeSupplement: { data: { id: 'atts_test', attributeId: 'attr_test', serviceId: 'osvc_test' } },
	freeText: undefined,
	translationKey: undefined,
}

beforeEach(() => {
	vi.clearAllMocks()
})

describe('service.attachServiceAttribute - Crowdin failures must not block the database write', () => {
	/**
	 * This handler used to call addSingleKey directly, unguarded - a Crowdin hiccup while attaching a
	 * text-valued attribute threw uncaught and aborted the whole attach before any DB write happened, same
	 * symptom as the SQSH bug class. Fix: wrap in try/catch, matching organization.updateBasic/service.create.
	 */
	it('still creates the attribute supplement when Crowdin sync throws', async () => {
		addSingleKeyMock.mockRejectedValue(new Error('Crowdin unreachable'))
		const { translationKeyCreate, attributeSupplementCreate } = makePrisma()

		const result = await attachServiceAttribute({
			ctx,
			input: {
				...baseInput,
				translationKey: { data: { key: 'k', text: 't' } },
				freeText: { data: { id: 'ftxt_test' } },
			},
		} as never)

		expect(translationKeyCreate).toHaveBeenCalledTimes(1)
		expect(attributeSupplementCreate).toHaveBeenCalledTimes(1)
		expect(result.attributeSupplement).toEqual({ id: 'atts_test' })
	})

	it('sets crowdinId on the translationKey create payload when Crowdin sync succeeds', async () => {
		addSingleKeyMock.mockResolvedValue({ id: 12345 } as never)
		const { translationKeyCreate } = makePrisma()

		await attachServiceAttribute({
			ctx,
			input: {
				...baseInput,
				translationKey: { data: { key: 'k', text: 't' } },
				freeText: { data: { id: 'ftxt_test' } },
			},
		} as never)

		const [callArgs] = translationKeyCreate.mock.calls[0] as [{ data: { crowdinId?: number } }]
		expect(callArgs.data.crowdinId).toBe(12345)
	})
})

describe('service.attachServiceAttribute - no-text attribute (boolean/data only)', () => {
	it('skips Crowdin and translationKey/freeText creation entirely when there is no text', async () => {
		const { translationKeyCreate, freeTextCreate, attributeSupplementCreate } = makePrisma()

		const result = await attachServiceAttribute({ ctx, input: baseInput } as never)

		expect(addSingleKeyMock).not.toHaveBeenCalled()
		expect(translationKeyCreate).not.toHaveBeenCalled()
		expect(freeTextCreate).not.toHaveBeenCalled()
		expect(attributeSupplementCreate).toHaveBeenCalledTimes(1)
		expect(result).toEqual({
			translationKey: undefined,
			freeText: undefined,
			attributeSupplement: { id: 'atts_test' },
		})
	})
})
