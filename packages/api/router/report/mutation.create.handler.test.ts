import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: create } = await import('./mutation.create.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const makePrisma = () => {
	const reportCreate = vi.fn().mockResolvedValue({ id: 'rprt_test' })
	getAuditedClientMock.mockReturnValue({ report: { create: reportCreate } } as never)
	return { reportCreate }
}

beforeEach(() => {
	vi.clearAllMocks()
})

const baseInput = {
	orgId: 'orgn_test',
	issueType: 'something-else' as const,
	userNote: 'The phone number is disconnected',
}

describe('report.create - anonymous vs. logged-in submission', () => {
	it('falls back to the zeroed placeholder actor and does not connect reportedBy when submitted anonymously', async () => {
		const { reportCreate } = makePrisma()

		await create({ ctx: {}, input: baseInput } as never)

		expect(getAuditedClientMock).toHaveBeenCalledWith('user_00000000000000000000000000')
		const call = reportCreate.mock.calls[0]?.[0] as { data: { reportedBy?: unknown } }
		expect(call.data.reportedBy).toBeUndefined()
	})

	it('connects reportedBy to the real actor when submitted by a logged-in user', async () => {
		const { reportCreate } = makePrisma()

		await create({ ctx: { actorId: 'user_real' }, input: baseInput } as never)

		expect(getAuditedClientMock).toHaveBeenCalledWith('user_real')
		const call = reportCreate.mock.calls[0]?.[0] as { data: { reportedBy?: { connect: { id: string } } } }
		expect(call.data.reportedBy).toEqual({ connect: { id: 'user_real' } })
	})
})

describe('report.create - org vs. service target', () => {
	it('connects only the organization when no serviceId is given', async () => {
		const { reportCreate } = makePrisma()

		await create({ ctx: {}, input: { ...baseInput, orgId: 'orgn_test' } } as never)

		const call = reportCreate.mock.calls[0]?.[0] as {
			data: { organization: { connect: { id: string } }; service?: unknown }
		}
		expect(call.data.organization).toEqual({ connect: { id: 'orgn_test' } })
		expect(call.data.service).toBeUndefined()
	})

	it('also connects the service when a serviceId is given', async () => {
		const { reportCreate } = makePrisma()

		await create({ ctx: {}, input: { ...baseInput, serviceId: 'srvc_test' } } as never)

		const call = reportCreate.mock.calls[0]?.[0] as { data: { service?: { connect: { id: string } } } }
		expect(call.data.service).toEqual({ connect: { id: 'srvc_test' } })
	})
})

describe('report.create - issueType enum mapping', () => {
	it.each([
		['closed-inactive', 'CLOSED_INACTIVE'],
		['incorrect-info', 'INCORRECT_INFO'],
		['translation-quality', 'TRANSLATION_QUALITY'],
		['something-else', 'SOMETHING_ELSE'],
	] as const)('maps %s to %s', async (issueType, expected) => {
		const { reportCreate } = makePrisma()

		await create({ ctx: {}, input: { ...baseInput, issueType } } as never)

		const call = reportCreate.mock.calls[0]?.[0] as { data: { issueType: string } }
		expect(call.data.issueType).toBe(expected)
	})
})

describe('report.create - optional fields', () => {
	it('defaults incorrectFields to an empty array when none are given', async () => {
		const { reportCreate } = makePrisma()

		await create({ ctx: {}, input: baseInput } as never)

		const call = reportCreate.mock.calls[0]?.[0] as { data: { incorrectFields: string[] } }
		expect(call.data.incorrectFields).toEqual([])
	})

	it('passes through the given incorrectInfoFields', async () => {
		const { reportCreate } = makePrisma()

		await create({
			ctx: {},
			input: { ...baseInput, issueType: 'incorrect-info', incorrectInfoFields: ['name', 'description'] },
		} as never)

		const call = reportCreate.mock.calls[0]?.[0] as { data: { incorrectFields: string[] } }
		expect(call.data.incorrectFields).toEqual(['name', 'description'])
	})

	it('connects language only when one is given', async () => {
		const { reportCreate: withLang } = makePrisma()
		await create({ ctx: {}, input: { ...baseInput, language: 'es' } } as never)
		const withLangCall = withLang.mock.calls[0]?.[0] as {
			data: { language?: { connect: { localeCode: string } } }
		}
		expect(withLangCall.data.language).toEqual({ connect: { localeCode: 'es' } })

		const { reportCreate: withoutLang } = makePrisma()
		await create({ ctx: {}, input: baseInput } as never)
		const withoutLangCall = withoutLang.mock.calls[0]?.[0] as { data: { language?: unknown } }
		expect(withoutLangCall.data.language).toBeUndefined()
	})

	it('carries the submitted name/email through as snapshot fields, not a user relation', async () => {
		const { reportCreate } = makePrisma()

		await create({
			ctx: {},
			input: { ...baseInput, user: { name: 'Jane Doe', email: 'jane@example.org' } },
		} as never)

		const call = reportCreate.mock.calls[0]?.[0] as { data: { userName?: string; userEmail?: string } }
		expect(call.data.userName).toBe('Jane Doe')
		expect(call.data.userEmail).toBe('jane@example.org')
	})
})
