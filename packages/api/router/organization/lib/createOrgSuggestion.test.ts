import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
	generateId: vi.fn((prefix: string) => `${prefix}_generated`),
	generateNestedFreeText: vi.fn(({ text }: { text: string }) => ({
		create: { tsKey: { create: { key: 'orgn_generated.description', text } } },
	})),
	generateUniqueSlug: vi.fn().mockResolvedValue('test-org-slug'),
}))
vi.mock('@weareinreach/crowdin/api', () => ({
	addSingleKeyFromNestedFreetextCreate: vi.fn(),
	buildContextUrl: vi.fn(() => 'https://example.com/context'),
}))
vi.mock('@weareinreach/util/logger', () => ({
	createLoggerInstance: () => ({ error: vi.fn() }),
}))
vi.mock('../../orgUrlDuplicateException/lib/findMatchingException', () => ({
	findMatchingException: vi.fn().mockResolvedValue(null),
}))

const { addSingleKeyFromNestedFreetextCreate } = await import('@weareinreach/crowdin/api')
const { getAuditedClient } = await import('@weareinreach/db')
const { createOrgSuggestion } = await import('./createOrgSuggestion')

const addSingleKeyMock = vi.mocked(addSingleKeyFromNestedFreetextCreate)
const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

type FixtureUser = { roles: never[]; permissions: { permission: { name: string } }[] }
const noAccessUser: FixtureUser = { roles: [], permissions: [] }
const dataPortalUser: FixtureUser = {
	roles: [],
	permissions: [{ permission: { name: 'dataPortalManager' } }],
}

const makePrisma = ({
	user = noAccessUser,
	existingWebsites = [] as { url: string }[],
}: { user?: FixtureUser; existingWebsites?: { url: string }[] } = {}) => {
	const organizationCreate = vi.fn().mockResolvedValue({})
	const suggestionCreate = vi.fn().mockResolvedValue({})
	const orgWebsiteCreate = vi.fn().mockResolvedValue({})
	const govDistFindFirst = vi.fn().mockResolvedValue(null)
	const attributeSupplementCreate = vi.fn().mockResolvedValue({})
	const userFindUnique = vi.fn().mockResolvedValue(user)
	const orgWebsiteFindMany = vi.fn().mockResolvedValue(existingWebsites)

	getAuditedClientMock.mockReturnValue({
		user: { findUnique: userFindUnique },
		orgWebsite: { findMany: orgWebsiteFindMany },
		$transaction: (cb: (tx: unknown) => unknown) =>
			cb({
				organization: { create: organizationCreate },
				suggestion: { create: suggestionCreate },
				orgWebsite: { create: orgWebsiteCreate },
				govDist: { findFirst: govDistFindFirst },
				attributeSupplement: { create: attributeSupplementCreate },
			}),
	} as never)

	return {
		organizationCreate,
		suggestionCreate,
		orgWebsiteCreate,
		govDistFindFirst,
		attributeSupplementCreate,
		userFindUnique,
		orgWebsiteFindMany,
	}
}

const baseInput = {
	countryId: 'ctry_test',
	orgName: 'Test Org',
	orgSlug: 'test-org',
	orgWebsite: 'https://example.org',
}

beforeEach(() => {
	vi.clearAllMocks()
})

describe('createOrgSuggestion - Crowdin failures must not block organization creation', () => {
	/**
	 * This Crowdin call used to be unguarded - a Crowdin hiccup while creating a Data Portal org (the only
	 * caller that ever passes `description`) threw uncaught and aborted the whole submission before any DB
	 * write happened, same bug class as the SQSH fix. Fix: wrap in try/catch, matching
	 * organization.updateBasic's convention.
	 */
	it('still creates the organization when Crowdin sync throws for the description', async () => {
		addSingleKeyMock.mockRejectedValue(new Error('Crowdin unreachable'))
		const { organizationCreate } = makePrisma()

		const result = await createOrgSuggestion({
			ctx,
			input: baseInput,
			sourceValue: 'data-portal',
			sourceType: 'STAFF' as never,
			description: 'A description',
		} as never)

		expect(organizationCreate).toHaveBeenCalledTimes(1)
		expect(result).toEqual({ id: 'organization_generated', slug: 'test-org-slug' })
	})

	it('sets crowdinId on the description create payload when Crowdin sync succeeds', async () => {
		addSingleKeyMock.mockResolvedValue({ id: 999 } as never)
		const { organizationCreate } = makePrisma()

		await createOrgSuggestion({
			ctx,
			input: baseInput,
			sourceValue: 'data-portal',
			sourceType: 'STAFF' as never,
			description: 'A description',
		} as never)

		const [{ data }] = organizationCreate.mock.calls[0] as [
			{ data: { description?: { create: { tsKey: { create: { crowdinId?: number } } } } } },
		]
		expect(data.description?.create.tsKey.create.crowdinId).toBe(999)
	})
})

describe('createOrgSuggestion - new organization creation', () => {
	it('creates the organization, suggestion, and website', async () => {
		const { organizationCreate, suggestionCreate, orgWebsiteCreate } = makePrisma()

		await createOrgSuggestion({
			ctx,
			input: baseInput,
			sourceValue: 'suggestion',
			sourceType: 'USER' as never,
		} as never)

		expect(organizationCreate).toHaveBeenCalledTimes(1)
		expect(suggestionCreate).toHaveBeenCalledTimes(1)
		expect(orgWebsiteCreate).toHaveBeenCalledWith({
			data: { organizationId: 'organization_generated', url: 'https://example.org' },
		})
	})

	it('creates a location marked primary when an address is provided', async () => {
		const { organizationCreate: _oc, ...rest } = makePrisma()
		void _oc

		const orgLocationCreate = vi.fn().mockResolvedValue({})
		getAuditedClientMock.mockReturnValue({
			user: { findUnique: rest.userFindUnique },
			orgWebsite: { findMany: rest.orgWebsiteFindMany },
			$transaction: (cb: (tx: unknown) => unknown) =>
				cb({
					organization: { create: vi.fn().mockResolvedValue({}) },
					suggestion: { create: vi.fn().mockResolvedValue({}) },
					orgWebsite: { create: vi.fn().mockResolvedValue({}) },
					orgLocation: { create: orgLocationCreate },
					govDist: { findFirst: rest.govDistFindFirst },
					attributeSupplement: { create: vi.fn().mockResolvedValue({}) },
				}),
		} as never)

		await createOrgSuggestion({
			ctx,
			input: { ...baseInput, orgAddress: { street1: '123 Main St', city: 'Testville', postCode: '12345' } },
			sourceValue: 'suggestion',
			sourceType: 'USER' as never,
		} as never)

		expect(orgLocationCreate).toHaveBeenCalledWith({
			data: expect.objectContaining({ primary: true, city: 'Testville', street1: '123 Main St' }),
		})
	})

	it('creates an AttributeSupplement for each selected community focus', async () => {
		const { attributeSupplementCreate } = makePrisma()

		await createOrgSuggestion({
			ctx,
			input: { ...baseInput, communityFocus: ['attr_a', 'attr_b'] },
			sourceValue: 'suggestion',
			sourceType: 'USER' as never,
		} as never)

		expect(attributeSupplementCreate).toHaveBeenCalledTimes(2)
	})

	it('rejects a website that already matches a published organization', async () => {
		makePrisma({ existingWebsites: [{ url: 'https://example.org' }] })

		await expect(
			createOrgSuggestion({
				ctx,
				input: baseInput,
				sourceValue: 'suggestion',
				sourceType: 'USER' as never,
			} as never)
		).rejects.toMatchObject({ code: 'CONFLICT' })
	})
})

describe('createOrgSuggestion - existingOrgId (add-to-existing) access control', () => {
	it('rejects a caller with no Data Portal access', async () => {
		makePrisma({ user: noAccessUser })

		await expect(
			createOrgSuggestion({
				ctx,
				input: { ...baseInput, existingOrgId: 'orgn_existing' },
				sourceValue: 'data-portal',
				sourceType: 'STAFF' as never,
			} as never)
		).rejects.toMatchObject({ code: 'FORBIDDEN' })
	})

	it('allows a Data Portal user and skips creating a new organization row', async () => {
		const { organizationCreate, suggestionCreate } = makePrisma({ user: dataPortalUser })

		await createOrgSuggestion({
			ctx,
			input: { ...baseInput, existingOrgId: 'orgn_existing' },
			sourceValue: 'data-portal',
			sourceType: 'STAFF' as never,
		} as never)

		expect(organizationCreate).not.toHaveBeenCalled()
		expect(suggestionCreate).toHaveBeenCalledWith({
			data: expect.objectContaining({ organizationId: 'orgn_existing' }),
		})
	})
})
