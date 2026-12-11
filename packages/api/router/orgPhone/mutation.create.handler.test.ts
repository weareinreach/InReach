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
const { default: create } = await import('./mutation.create.handler')

const addSingleKeyMock = vi.mocked(addSingleKey)
const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

const makePrisma = () => {
	const findUniqueOrThrow = vi.fn().mockResolvedValue({ slug: 'test-org' })
	const orgPhoneCreate = vi.fn().mockResolvedValue({ id: 'orgPhone_test' })
	getAuditedClientMock.mockReturnValue({
		organization: { findUniqueOrThrow },
		$transaction: (cb: (tx: unknown) => unknown) => cb({ orgPhone: { create: orgPhoneCreate } }),
	} as never)
	return { findUniqueOrThrow, orgPhoneCreate }
}

const baseInput = {
	orgId: 'organization_test',
	data: {
		id: 'orgPhone_test',
		number: '555-123-4567',
		country: { connect: { id: 'country_test' } },
	},
}

const withDescription = {
	...baseInput,
	data: {
		...baseInput.data,
		description: { create: { tsKey: { create: { key: 'phoneDesc.k', text: 'Call us' } } } },
	},
}

const withPhoneTypeNew = {
	...baseInput,
	data: {
		...baseInput.data,
		phoneType: {
			create: {
				key: { create: { key: 'fax', text: 'Fax', namespace: { connect: { name: 'phone-type' } } } },
			},
		},
	},
}

beforeEach(() => {
	vi.clearAllMocks()
})

/**
 * Same unguarded-Crowdin-call bug class as the SQSH service-description fix (see location/mutation.update and
 * organization.attachAttribute): a Crowdin hiccup here used to throw uncaught and abort creating the phone
 * number entirely before any DB write happened.
 */
describe('orgPhone.create - Crowdin failures must not block creating the phone number', () => {
	it('still creates the phone when Crowdin sync throws for the description', async () => {
		addSingleKeyMock.mockRejectedValue(new Error('Crowdin unreachable'))
		const { orgPhoneCreate } = makePrisma()

		const result = await create({ ctx, input: withDescription } as never)

		expect(orgPhoneCreate).toHaveBeenCalledTimes(1)
		expect(result).toEqual({ id: 'orgPhone_test' })
	})

	it('still creates the phone when Crowdin sync throws for a new phone type', async () => {
		addSingleKeyMock.mockRejectedValue(new Error('Crowdin unreachable'))
		const { orgPhoneCreate } = makePrisma()

		const result = await create({ ctx, input: withPhoneTypeNew } as never)

		expect(orgPhoneCreate).toHaveBeenCalledTimes(1)
		expect(result).toEqual({ id: 'orgPhone_test' })
	})

	it('sets crowdinId on the description create payload when Crowdin sync succeeds', async () => {
		addSingleKeyMock.mockResolvedValue({ id: 555 } as never)
		const { orgPhoneCreate } = makePrisma()

		await create({ ctx, input: withDescription } as never)

		const [{ data }] = orgPhoneCreate.mock.calls[0] as [
			{ data: { description: { create: { tsKey: { create: { crowdinId?: number } } } } } },
		]
		expect(data.description.create.tsKey.create.crowdinId).toBe(555)
	})

	it('sets crowdinId on the phone type create payload when Crowdin sync succeeds', async () => {
		addSingleKeyMock.mockResolvedValue({ id: 777 } as never)
		const { orgPhoneCreate } = makePrisma()

		await create({ ctx, input: withPhoneTypeNew } as never)

		const [{ data }] = orgPhoneCreate.mock.calls[0] as [
			{ data: { phoneType: { create: { key: { create: { crowdinId?: number } } } } } },
		]
		expect(data.phoneType.create.key.create.crowdinId).toBe(777)
	})

	it('skips Crowdin entirely when there is no description and no new phone type', async () => {
		const { orgPhoneCreate } = makePrisma()

		await create({ ctx, input: baseInput } as never)

		expect(addSingleKeyMock).not.toHaveBeenCalled()
		expect(orgPhoneCreate).toHaveBeenCalledTimes(1)
	})
})
