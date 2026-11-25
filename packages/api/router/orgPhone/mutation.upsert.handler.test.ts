import { describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
	generateId: vi.fn((prefix: string) => `${prefix}_generated`),
	generateNestedFreeTextUpsert: vi.fn(),
	slug: vi.fn((text: string) => text.trim().toLowerCase().replace(/\s+/g, '-')),
	Prisma: {},
}))
vi.mock('@weareinreach/crowdin/api', () => ({
	buildContextUrl: vi.fn(),
	syncDatabaseStringIfChanged: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: upsert } = await import('./mutation.upsert.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const makeTx = (phoneTypeOverrides?: { findFirst?: unknown; create?: unknown; findUnique?: unknown }) => {
	const orgPhoneCreate = vi.fn().mockResolvedValue({ id: 'orgPhone_test' })
	const orgPhoneUpdate = vi.fn().mockResolvedValue({ id: 'orgPhone_test' })
	// Default: no descriptionRequired flag, and no existing type to redirect a new type name onto - tests
	// exercising the phoneTypeNew/descriptionRequired paths pass their own overrides.
	const phoneTypeFindFirst = vi.fn().mockResolvedValue(phoneTypeOverrides?.findFirst ?? null)
	const phoneTypeCreate = vi.fn().mockResolvedValue(phoneTypeOverrides?.create ?? { id: 'phoneType_created' })
	const phoneTypeFindUnique = vi
		.fn()
		.mockResolvedValue(
			phoneTypeOverrides?.findUnique ?? { descriptionRequired: false, descriptionGuidance: null }
		)
	getAuditedClientMock.mockReturnValue({
		$transaction: (cb: (tx: unknown) => unknown) =>
			cb({ orgPhone: { create: orgPhoneCreate, update: orgPhoneUpdate } }),
		phoneType: { findFirst: phoneTypeFindFirst, create: phoneTypeCreate, findUnique: phoneTypeFindUnique },
	} as never)
	return { orgPhoneCreate, orgPhoneUpdate, phoneTypeFindFirst, phoneTypeCreate, phoneTypeFindUnique }
}

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

describe('orgPhone.upsert - create', () => {
	/**
	 * Fixed via two layers: the zod schema now requires orgId on create (the authoritative fix for any real
	 * tRPC caller), and the handler itself uses createOneRequired (invariant-backed) instead of createOne, so
	 * even a caller that bypasses the schema entirely - like this test, which calls the handler directly - gets
	 * a clear rejection instead of silently creating an orphan.
	 */
	it('rejects creating a phone with no orgId - never creates an orphan', async () => {
		const { orgPhoneCreate } = makeTx()

		await expect(
			upsert({
				ctx,
				input: {
					operation: 'create',
					number: '+15555550100',
					countryId: 'country_test',
					// orgId intentionally omitted
				},
			} as never)
		).rejects.toThrow()

		expect(orgPhoneCreate).not.toHaveBeenCalled()
	})

	it('links the phone to its organization when orgId is provided', async () => {
		const { orgPhoneCreate } = makeTx()

		await upsert({
			ctx,
			input: {
				operation: 'create',
				number: '+15555550100',
				countryId: 'country_test',
				orgId: 'organization_test',
			},
		} as never)

		const [{ data }] = orgPhoneCreate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.organization).toEqual({ create: { organizationId: 'organization_test' } })
	})

	it('does not attempt to disconnect a phone type on create when phoneTypeId is null - there is nothing to disconnect yet', async () => {
		const { orgPhoneCreate } = makeTx()

		await upsert({
			ctx,
			input: {
				operation: 'create',
				number: '+15555550100',
				countryId: 'country_test',
				orgId: 'organization_test',
				phoneTypeId: null,
			},
		} as never)

		const [{ data }] = orgPhoneCreate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.phoneType).toBeUndefined()
	})

	it('uses the client-supplied id when one is passed', async () => {
		const { orgPhoneCreate } = makeTx()

		await upsert({
			ctx,
			input: {
				operation: 'create',
				id: 'orgPhone_clientsupplied',
				number: '+15555550100',
				countryId: 'country_test',
				orgId: 'organization_test',
			},
		} as never)

		const [{ data }] = orgPhoneCreate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.id).toBe('orgPhone_clientsupplied')
	})

	/**
	 * Fixed: the create/update branch now keys only on `isCreate`, never on whether a required field happens to
	 * be present - so operation:'create' can no longer silently fall through to calling .update() on a row that
	 * was never created. A genuinely missing countryId (bypassing the schema, which requires it) now surfaces
	 * as a clear rejection from connectOneRequired's own invariant, inside the create attempt itself, rather
	 * than being reinterpreted as "do an update instead."
	 */
	it('rejects create when countryId is missing - never silently falls through to update', async () => {
		const { orgPhoneUpdate } = makeTx()

		await expect(
			upsert({
				ctx,
				input: {
					operation: 'create',
					number: '+15555550100',
					orgId: 'organization_test',
					// countryId intentionally omitted, bypassing the schema's own requirement
				},
			} as never)
		).rejects.toThrow()

		expect(orgPhoneUpdate).not.toHaveBeenCalled()
	})
})

describe('orgPhone.upsert - update', () => {
	/**
	 * Same defect as mutation.update.handler.ts, present a second time here since `upsert` has its own
	 * independent update branch: `connectOne(phoneTypeId, 'id')` (mutation.upsert.handler.ts:111) treats `null`
	 * (explicit clear) the same as `undefined` (leave alone) - both are falsy to `connectOne`'s own `!data`
	 * check.
	 */
	it('disconnects the phone type relation when phoneTypeId is explicitly set to null', async () => {
		const { orgPhoneUpdate } = makeTx()

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', phoneTypeId: null },
		} as never)

		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.phoneType).toEqual({ disconnect: true })
	})

	it('connects a new phone type when phoneTypeId is set to a real id', async () => {
		const { orgPhoneUpdate } = makeTx()

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', phoneTypeId: 'phoneType_fax' },
		} as never)

		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.phoneType).toEqual({ connect: { id: 'phoneType_fax' } })
	})

	it('leaves the phone type relation untouched when phoneTypeId is omitted', async () => {
		const { orgPhoneUpdate } = makeTx()

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', ext: 'x123' },
		} as never)

		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.phoneType).toBeUndefined()
	})

	it('does not touch the country relation when countryId is omitted', async () => {
		const { orgPhoneUpdate } = makeTx()

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', ext: 'x123' },
		} as never)

		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.country).toBeUndefined()
	})

	it('connects the country when countryId is provided', async () => {
		const { orgPhoneUpdate } = makeTx()

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', countryId: 'country_ca' },
		} as never)

		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.country).toEqual({ connect: { id: 'country_ca' } })
	})
})

/**
 * #2100: a phone created from a location's "Create new" used to be linked to that location by a second,
 * separate mutation the drawer fired after the create succeeded - with no error handling, so a failure there
 * left the phone silently org-only. The location now travels with the create and is linked in the same
 * transaction.
 */
describe('orgPhone.upsert - location link (#2100)', () => {
	const createInput = {
		operation: 'create',
		number: '+15555550100',
		countryId: 'country_test',
		orgId: 'organization_test',
	}

	it('links the new phone to the location in the same create when orgLocationId is passed', async () => {
		const { orgPhoneCreate } = makeTx()

		await upsert({ ctx, input: { ...createInput, orgLocationId: 'orgLocation_test' } } as never)

		const [{ data }] = orgPhoneCreate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.locations).toEqual({ create: { orgLocationId: 'orgLocation_test' } })
		expect(data.organization).toEqual({ create: { organizationId: 'organization_test' } })
		// Not left in the scalar fields, where Prisma would reject it as an unknown column.
		expect(data).not.toHaveProperty('orgLocationId')
	})

	it('creates no location link for a plain org-level create', async () => {
		const { orgPhoneCreate } = makeTx()

		await upsert({ ctx, input: createInput } as never)

		const [{ data }] = orgPhoneCreate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.locations).toBeUndefined()
	})

	it('ignores orgLocationId on update - existing phones are linked through orgPhone.locationLink', async () => {
		const { orgPhoneUpdate } = makeTx()

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', orgLocationId: 'orgLocation_test' },
		} as never)

		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data).not.toHaveProperty('locations')
		expect(data).not.toHaveProperty('orgLocationId')
	})
})

/**
 * A phone added from a location's page belongs to that location, so it's created location-only - the same as
 * emails, websites and social media created from a location. Before this, phones were never marked, so the
 * only way to keep one off the org's page was orgPhone.forContactInfo's "linked to any location" rule.
 */
describe('orgPhone.upsert - created from a location is location-only', () => {
	const createInput = {
		operation: 'create',
		number: '+15555550100',
		countryId: 'country_test',
		orgId: 'organization_test',
		// The drawer always sends this for a new phone.
		locationOnly: false,
	}

	it("marks a phone added from a location's page location-only", async () => {
		const { orgPhoneCreate } = makeTx()

		await upsert({ ctx, input: { ...createInput, orgLocationId: 'orgLocation_test' } } as never)

		const [{ data }] = orgPhoneCreate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.locationOnly).toBe(true)
	})

	it("leaves a phone added from the org's page as sent", async () => {
		const { orgPhoneCreate } = makeTx()

		await upsert({ ctx, input: createInput } as never)

		const [{ data }] = orgPhoneCreate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.locationOnly).toBe(false)
	})

	it('does not change locationOnly when an existing phone is saved from a location page', async () => {
		const { orgPhoneUpdate } = makeTx()

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', orgLocationId: 'orgLocation_test' },
		} as never)

		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data).not.toHaveProperty('locationOnly')
	})
})

/**
 * No more "Custom Text" - a typed type name that doesn't match an existing PhoneType either redirects to a
 * case-insensitive exact match, or creates a new one on the spot. Neither path leaves a phone with no type.
 */
describe('orgPhone.upsert - phoneTypeNew resolution', () => {
	it('redirects to an existing type on a case-insensitive exact match instead of creating a duplicate', async () => {
		const { orgPhoneUpdate, phoneTypeFindFirst, phoneTypeCreate } = makeTx({
			findFirst: { id: 'phoneType_main' },
		})

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', phoneTypeNew: 'main' },
		} as never)

		expect(phoneTypeFindFirst).toHaveBeenCalledWith(
			expect.objectContaining({ where: { type: { equals: 'main', mode: 'insensitive' } } })
		)
		expect(phoneTypeCreate).not.toHaveBeenCalled()
		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.phoneType).toEqual({ connect: { id: 'phoneType_main' } })
	})

	it('creates a new phone type when nothing matches', async () => {
		const { orgPhoneUpdate, phoneTypeCreate } = makeTx({
			findFirst: null,
			create: { id: 'phoneType_warmline' },
		})

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', phoneTypeNew: 'Warmline' },
		} as never)

		expect(phoneTypeCreate).toHaveBeenCalledWith(
			expect.objectContaining({
				data: expect.objectContaining({ type: 'Warmline' }),
			})
		)
		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.phoneType).toEqual({ connect: { id: 'phoneType_warmline' } })
	})

	it('prefers an explicit phoneTypeId over phoneTypeNew when both are somehow present', async () => {
		const { orgPhoneUpdate, phoneTypeFindFirst, phoneTypeCreate } = makeTx()

		await upsert({
			ctx,
			input: {
				operation: 'update',
				id: 'orgPhone_test',
				phoneTypeId: 'phoneType_explicit',
				phoneTypeNew: 'Should be ignored',
			},
		} as never)

		expect(phoneTypeFindFirst).not.toHaveBeenCalled()
		expect(phoneTypeCreate).not.toHaveBeenCalled()
		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.phoneType).toEqual({ connect: { id: 'phoneType_explicit' } })
	})
})

/**
 * Types like Hotline/Helpline (Bucket 3) require a description - checked server-side against whichever type
 * just got resolved, not hardcoded to one type's id.
 */
describe('orgPhone.upsert - descriptionRequired enforcement', () => {
	it('rejects saving a descriptionRequired type with no description', async () => {
		makeTx({ findUnique: { descriptionRequired: true, descriptionGuidance: 'Explain the hours' } })

		await expect(
			upsert({
				ctx,
				input: { operation: 'update', id: 'orgPhone_test', phoneTypeId: 'phoneType_hotline' },
			} as never)
		).rejects.toThrow('Explain the hours')
	})

	it('allows saving a descriptionRequired type when a description is provided', async () => {
		const { orgPhoneUpdate } = makeTx({
			findUnique: { descriptionRequired: true, descriptionGuidance: 'Explain the hours' },
		})

		await upsert({
			ctx,
			input: {
				operation: 'update',
				id: 'orgPhone_test',
				phoneTypeId: 'phoneType_hotline',
				description: '24/7 crisis line',
			},
		} as never)

		expect(orgPhoneUpdate).toHaveBeenCalled()
	})

	it('does not require a description for a type with descriptionRequired: false', async () => {
		const { orgPhoneUpdate } = makeTx({
			findUnique: { descriptionRequired: false, descriptionGuidance: null },
		})

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', phoneTypeId: 'phoneType_office' },
		} as never)

		expect(orgPhoneUpdate).toHaveBeenCalled()
	})
})
