import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
	generateId: vi.fn((prefix: string) => `${prefix}_generated`),
	generateNestedFreeText: vi.fn(() => ({ create: { tsKey: { create: { key: 'desc-key', text: 'desc' } } } })),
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
	const orgWebsiteCreate = vi.fn().mockResolvedValue({ id: 'orgWebsite_generated' })
	getAuditedClientMock.mockReturnValue({
		organization: { findUniqueOrThrow: vi.fn().mockResolvedValue({ slug: 'test-org' }) },
		$transaction: (cb: (tx: unknown) => unknown) => cb({ orgWebsite: { create: orgWebsiteCreate } }),
	} as never)
	return { orgWebsiteCreate }
}

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never
const baseInput = {
	orgId: 'orgn_test',
	data: {
		url: 'https://example.org',
		organizationId: 'orgn_test',
		orgLocationOnly: false,
		description: 'Main site',
	},
}

beforeEach(() => {
	vi.clearAllMocks()
})

describe('orgWebsite.create - Crowdin failures must not block the database write', () => {
	it('still creates the website when Crowdin sync throws', async () => {
		syncMock.mockRejectedValue(new Error('Crowdin unreachable'))
		const { orgWebsiteCreate } = makePrisma()

		const result = await create({ ctx, input: baseInput } as never)

		expect(orgWebsiteCreate).toHaveBeenCalledTimes(1)
		expect(result).toEqual({ id: 'orgWebsite_generated' })
	})

	it('sets crowdinId on the description when Crowdin sync succeeds', async () => {
		syncMock.mockResolvedValue(11111)
		const { orgWebsiteCreate } = makePrisma()

		await create({ ctx, input: baseInput } as never)

		const [{ data }] = orgWebsiteCreate.mock.calls[0] as [
			{ data: { description: { create: { tsKey: { create: { crowdinId?: number } } } } } },
		]
		expect(data.description.create.tsKey.create.crowdinId).toBe(11111)
	})
})
