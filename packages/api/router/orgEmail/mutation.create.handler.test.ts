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
const { default: create } = await import('./mutation.create.handler')

const syncMock = vi.mocked(syncDatabaseStringIfChanged)
const getAuditedClientMock = vi.mocked(getAuditedClient)

const makePrisma = () => {
	const orgEmailCreate = vi.fn().mockResolvedValue({ id: 'orgEmail_generated' })
	getAuditedClientMock.mockReturnValue({
		organization: { findUniqueOrThrow: vi.fn().mockResolvedValue({ slug: 'test-org' }) },
		$transaction: (cb: (tx: unknown) => unknown) => cb({ orgEmail: { create: orgEmailCreate } }),
	} as never)
	return { orgEmailCreate }
}

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never
const baseInput = {
	orgId: 'orgn_test',
	data: {
		email: 'test@example.org',
		description: {
			create: { tsKey: { create: { key: 'orgn_test.email.description', text: 'A description' } } },
		},
	},
}

beforeEach(() => {
	vi.clearAllMocks()
})

describe('orgEmail.create - Crowdin failures must not block the database write', () => {
	/** Same bug shape as service.create - Crowdin's addSingleKey was called directly, unguarded. */
	it('still creates the email when Crowdin sync throws', async () => {
		syncMock.mockRejectedValue(new Error('Crowdin unreachable'))
		const { orgEmailCreate } = makePrisma()

		const result = await create({ ctx, input: baseInput } as never)

		expect(orgEmailCreate).toHaveBeenCalledTimes(1)
		expect(result).toEqual({ id: 'orgEmail_generated' })
	})

	it('sets crowdinId on the description when Crowdin sync succeeds', async () => {
		syncMock.mockResolvedValue(67890)
		const { orgEmailCreate } = makePrisma()

		await create({ ctx, input: baseInput } as never)

		const [{ data }] = orgEmailCreate.mock.calls[0] as [
			{ data: { description: { create: { tsKey: { create: { crowdinId?: number } } } } } },
		]
		expect(data.description.create.tsKey.create.crowdinId).toBe(67890)
	})

	it('skips the Crowdin call entirely when no description is submitted', async () => {
		const { orgEmailCreate } = makePrisma()

		await create({ ctx, input: { orgId: 'orgn_test', data: { email: 'test@example.org' } } } as never)

		expect(syncMock).not.toHaveBeenCalled()
		expect(orgEmailCreate).toHaveBeenCalledTimes(1)
	})
})
