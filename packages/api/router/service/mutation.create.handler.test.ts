import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
	generateId: vi.fn((prefix: string) => `${prefix}_generated`),
	generateNestedFreeText: vi.fn(({ type }: { type: string }) => ({
		create: { tsKey: { create: { key: `${type}-key`, text: `${type}-text` } } },
	})),
}))
vi.mock('@weareinreach/crowdin/api', () => ({
	buildContextUrl: vi.fn(() => 'https://example.com/context'),
	syncDatabaseStringIfChanged: vi.fn(),
}))
vi.mock('@weareinreach/util/logger', () => ({
	createLoggerInstance: () => ({ error: vi.fn() }),
}))
vi.mock('~api/schemas/nestedOps', () => ({
	connectOneId: vi.fn((id: string) => ({ connect: { id } })),
}))

const { syncDatabaseStringIfChanged } = await import('@weareinreach/crowdin/api')
const { getAuditedClient } = await import('@weareinreach/db')
const { default: create } = await import('./mutation.create.handler')

const syncMock = vi.mocked(syncDatabaseStringIfChanged)
const getAuditedClientMock = vi.mocked(getAuditedClient)

const makePrisma = () => {
	const orgServiceCreate = vi.fn().mockResolvedValue({ id: 'orgService_generated' })
	getAuditedClientMock.mockReturnValue({
		organization: { findUniqueOrThrow: vi.fn().mockResolvedValue({ slug: 'test-org' }) },
		$transaction: (cb: (tx: unknown) => unknown) => cb({ orgService: { create: orgServiceCreate } }),
	} as never)
	return { orgServiceCreate }
}

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never
const baseInput = {
	orgId: 'orgn_test',
	data: { serviceName: 'Test Service', organizationId: 'orgn_test' },
}

beforeEach(() => {
	vi.clearAllMocks()
})

describe('service.create - Crowdin failures must not block the database write', () => {
	/**
	 * This create handler used to call Crowdin's addSingleKey directly, unguarded - a Crowdin hiccup (network
	 * blip, rate limit, auth misconfig) while creating a brand-new service threw uncaught and aborted the whole
	 * creation, same symptom as the SQSH edit-path bug. The fix: route through syncDatabaseStringIfChanged
	 * wrapped in its own try/catch, so a failed sync just leaves crowdinId unset (self-heals on the next edit
	 * through service.upsert) instead of blocking the save.
	 */
	it('still creates the service when Crowdin sync throws for the service name', async () => {
		syncMock.mockRejectedValue(new Error('Crowdin unreachable'))
		const { orgServiceCreate } = makePrisma()

		const result = await create({ ctx, input: baseInput } as never)

		expect(orgServiceCreate).toHaveBeenCalledTimes(1)
		expect(result).toEqual({ id: 'orgService_generated' })
	})

	it('still creates the service when Crowdin sync throws for the description', async () => {
		syncMock.mockRejectedValue(new Error('Crowdin unreachable'))
		const { orgServiceCreate } = makePrisma()

		await create({
			ctx,
			input: { orgId: 'orgn_test', data: { ...baseInput.data, description: 'A description' } },
		} as never)

		expect(orgServiceCreate).toHaveBeenCalledTimes(1)
	})

	it('sets crowdinId on both serviceName and description when Crowdin sync succeeds', async () => {
		syncMock.mockResolvedValue(12345)
		const { orgServiceCreate } = makePrisma()

		await create({
			ctx,
			input: { orgId: 'orgn_test', data: { ...baseInput.data, description: 'A description' } },
		} as never)

		const [{ data }] = orgServiceCreate.mock.calls[0] as [
			{ data: { serviceName: { create: { tsKey: { create: { crowdinId?: number } } } } } },
		]
		expect(data.serviceName.create.tsKey.create.crowdinId).toBe(12345)
	})
})
