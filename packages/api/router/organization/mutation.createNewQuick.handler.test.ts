import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))
vi.mock('@weareinreach/crowdin/api', () => ({
	addSingleKeyFromNestedFreetextCreate: vi.fn(),
	buildContextUrl: vi.fn(() => 'https://example.com/context'),
}))
vi.mock('@weareinreach/util/logger', () => ({
	createLoggerInstance: () => ({ error: vi.fn() }),
}))

const { addSingleKeyFromNestedFreetextCreate } = await import('@weareinreach/crowdin/api')
const { getAuditedClient } = await import('@weareinreach/db')
const { default: createNewQuick } = await import('./mutation.createNewQuick.handler')

const addSingleKeyMock = vi.mocked(addSingleKeyFromNestedFreetextCreate)
const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

beforeEach(() => {
	vi.clearAllMocks()
})

const makePrisma = () => {
	const organizationCreate = vi.fn().mockResolvedValue({ id: 'orgn_test' })
	getAuditedClientMock.mockReturnValue({
		$transaction: (cb: (tx: unknown) => unknown) => cb({ organization: { create: organizationCreate } }),
	} as never)
	return { organizationCreate }
}

describe('organization.createNewQuick - Crowdin failures must not block the database write', () => {
	/**
	 * This Crowdin call used to be unguarded - same bug class as the SQSH fix (organization.updateBasic) and
	 * service.create: a Crowdin hiccup threw uncaught and aborted the whole organization creation before any DB
	 * write happened. This procedure has no live UI caller today, but it's still wired into the router.
	 */
	it('still creates the organization when Crowdin sync throws for the description', async () => {
		addSingleKeyMock.mockRejectedValue(new Error('Crowdin unreachable'))
		const { organizationCreate } = makePrisma()

		const result = await createNewQuick({
			ctx,
			input: {
				data: {
					id: 'orgn_test',
					name: 'Test Org',
					slug: 'test-org',
					description: {
						create: { id: 'ftxt_test', tsKey: { create: { key: 'k', text: 't', namespace: {} } } },
					},
				},
			},
		} as never)

		expect(organizationCreate).toHaveBeenCalledTimes(1)
		expect(result).toEqual({ id: 'orgn_test' })
	})

	it('sets crowdinId on the description create payload when Crowdin sync succeeds', async () => {
		addSingleKeyMock.mockResolvedValue({ id: 777 } as never)
		const { organizationCreate } = makePrisma()

		await createNewQuick({
			ctx,
			input: {
				data: {
					id: 'orgn_test',
					name: 'Test Org',
					slug: 'test-org',
					description: {
						create: { id: 'ftxt_test', tsKey: { create: { key: 'k', text: 't', namespace: {} } } },
					},
				},
			},
		} as never)

		const [callArgs] = organizationCreate.mock.calls[0] as [
			{ data: { description: { create: { tsKey: { create: { crowdinId?: number } } } } } },
		]
		expect(callArgs.data.description.create.tsKey.create.crowdinId).toBe(777)
	})

	it('skips Crowdin entirely when there is no description', async () => {
		const { organizationCreate } = makePrisma()

		await createNewQuick({
			ctx,
			input: { data: { id: 'orgn_test', name: 'Test Org', slug: 'test-org' } },
		} as never)

		expect(addSingleKeyMock).not.toHaveBeenCalled()
		expect(organizationCreate).toHaveBeenCalledTimes(1)
	})
})
