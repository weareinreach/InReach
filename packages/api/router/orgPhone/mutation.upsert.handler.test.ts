import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
	generateId: vi.fn((prefix: string) => `${prefix}_generated`),
	generateFreeText: vi.fn(),
}))
vi.mock('@weareinreach/crowdin/api', () => ({
	buildContextUrl: vi.fn(),
	syncDatabaseStringIfChanged: vi.fn(),
	removeSingleKey: vi.fn(),
}))

const { getAuditedClient, generateFreeText } = await import('@weareinreach/db')
const { removeSingleKey } = await import('@weareinreach/crowdin/api')
const { default: upsert } = await import('./mutation.upsert.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)
const generateFreeTextMock = vi.mocked(generateFreeText)
const removeSingleKeyMock = vi.mocked(removeSingleKey)

/** Default: no existing description for this phone - the plain case. */
const makeTx = (overrides?: {
	phoneTypeFindUnique?: unknown
	currentDescriptionId?: string | null
	currentDeleted?: boolean
	freeTextFindUnique?: unknown
	/** What `tx.orgPhone.update(...)` resolves to - its `descriptionId` drives the deactivate/reactivate step. */
	updatedOrgPhone?: { id?: string; descriptionId?: string | null }
	/** What the tx-scoped `tx.freeText.findUnique(...)` (for `updatedOrgPhone.descriptionId`) resolves to. */
	txFreeTextResult?: { ns: string; key: string } | null
}) => {
	const orgPhoneCreate = vi.fn().mockResolvedValue({ id: 'orgPhone_test' })
	const orgPhoneUpdate = vi
		.fn()
		.mockResolvedValue({ id: 'orgPhone_test', descriptionId: null, ...overrides?.updatedOrgPhone })
	const translationKeyUpsert = vi.fn().mockResolvedValue({})
	const translationKeyDeleteTx = vi.fn().mockResolvedValue({})
	const translationKeyUpdateTx = vi.fn().mockResolvedValue({})
	const txFreeTextFindUnique = vi.fn().mockResolvedValue(overrides?.txFreeTextResult ?? null)

	const phoneTypeFindUnique = vi
		.fn()
		.mockResolvedValue(
			overrides?.phoneTypeFindUnique ?? { descriptionRequired: false, descriptionGuidance: null }
		)
	const orgPhoneFindUnique = vi.fn().mockResolvedValue({
		descriptionId: overrides?.currentDescriptionId ?? null,
		deleted: overrides?.currentDeleted ?? false,
	})
	const freeTextFindUnique = vi.fn().mockResolvedValue(overrides?.freeTextFindUnique ?? null)
	const translationKeyFindUnique = vi.fn().mockResolvedValue(null)

	getAuditedClientMock.mockReturnValue({
		$transaction: (cb: (tx: unknown) => unknown) =>
			cb({
				orgPhone: { create: orgPhoneCreate, update: orgPhoneUpdate },
				translationKey: {
					upsert: translationKeyUpsert,
					delete: translationKeyDeleteTx,
					update: translationKeyUpdateTx,
				},
				freeText: { findUnique: txFreeTextFindUnique },
			}),
		phoneType: { findUnique: phoneTypeFindUnique },
		organization: { findUniqueOrThrow: vi.fn().mockResolvedValue({ slug: 'org-slug' }) },
		orgPhone: { findUnique: orgPhoneFindUnique },
		freeText: { findUnique: freeTextFindUnique },
		translationKey: { findUnique: translationKeyFindUnique },
	} as never)

	return {
		orgPhoneCreate,
		orgPhoneUpdate,
		translationKeyUpsert,
		translationKeyDeleteTx,
		translationKeyUpdateTx,
		phoneTypeFindUnique,
		freeTextFindUnique,
	}
}

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

// Clears call history (not implementations) between tests - each test's own makeTx()/stub calls set fresh
// return values anyway, but without this, a `not.toHaveBeenCalled()` assertion can see a call left over from
// a previous test's shared module-level mock.
beforeEach(() => {
	vi.clearAllMocks()
})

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
 * Types like Hotline/Helpline and Other require a description - checked server-side against whichever type
 * just got resolved, not hardcoded to one type's id.
 */
describe('orgPhone.upsert - descriptionRequired enforcement', () => {
	it('rejects saving a descriptionRequired type with no description', async () => {
		makeTx({ phoneTypeFindUnique: { descriptionRequired: true, descriptionGuidance: 'Explain the hours' } })

		await expect(
			upsert({
				ctx,
				input: { operation: 'update', id: 'orgPhone_test', phoneTypeId: 'phoneType_hotline' },
			} as never)
		).rejects.toThrow('Explain the hours')
	})

	it('allows saving a descriptionRequired type when a description is provided', async () => {
		const { orgPhoneUpdate } = makeTx({
			phoneTypeFindUnique: { descriptionRequired: true, descriptionGuidance: 'Explain the hours' },
		})
		generateFreeTextMock.mockReturnValueOnce({
			translationKey: { key: 'org_test.orgPhone_test.description', text: '24/7 crisis line', ns: 'org-data' },
			freeText: { id: 'freeText_generated', ns: 'org-data', key: 'org_test.orgPhone_test.description' },
		} as never)

		await upsert({
			ctx,
			input: {
				operation: 'update',
				id: 'orgPhone_test',
				orgId: 'org_test',
				phoneTypeId: 'phoneType_hotline',
				description: '24/7 crisis line',
			},
		} as never)

		expect(orgPhoneUpdate).toHaveBeenCalled()
	})

	it('does not require a description for a type with descriptionRequired: false', async () => {
		const { orgPhoneUpdate } = makeTx({
			phoneTypeFindUnique: { descriptionRequired: false, descriptionGuidance: null },
		})

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', phoneTypeId: 'phoneType_office' },
		} as never)

		expect(orgPhoneUpdate).toHaveBeenCalled()
	})
})

/**
 * Each phone owns exactly one private FreeText description (1:1, `OrgPhone.descriptionId` is unique) - no
 * sharing/dedup across phones. Writing a description always upserts this phone's own TranslationKey in place;
 * clearing it deletes that TranslationKey (cascading to its FreeText row) and cleans up its Crowdin string.
 */
describe('orgPhone.upsert - own private description', () => {
	const key = 'org_test.orgPhone_test.description'
	const text = 'available from noon - 4pm M-F'

	const stubGenerateFreeText = (withText = text) => {
		generateFreeTextMock.mockReturnValueOnce({
			translationKey: { key, text: withText, ns: 'org-data' },
			freeText: { id: 'freeText_generated', ns: 'org-data', key },
		} as never)
	}

	it('upserts the TranslationKey by key and connects to it (first-time add)', async () => {
		stubGenerateFreeText()
		const { orgPhoneUpdate, translationKeyUpsert } = makeTx()

		await upsert({
			ctx,
			input: {
				operation: 'update',
				id: 'orgPhone_test',
				orgId: 'org_test',
				phoneTypeId: 'phoneType_office',
				description: text,
			},
		} as never)

		expect(translationKeyUpsert).toHaveBeenCalledWith({
			where: { ns_key: { ns: 'org-data', key } },
			create: { ns: 'org-data', key, text, crowdinId: undefined },
			update: { text },
		})
		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		const description = data.description as { upsert: { create: { tsKey: unknown } } }
		expect(description.upsert.create.tsKey).toEqual({ connect: { ns_key: { ns: 'org-data', key } } })
	})

	it('upserts (not creates) when editing an existing description - the same record is reused', async () => {
		stubGenerateFreeText('updated text')
		const { orgPhoneUpdate } = makeTx({ currentDescriptionId: 'freeText_mine' })

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', orgId: 'org_test', description: 'updated text' },
		} as never)

		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		const description = data.description as { create?: unknown; upsert?: unknown }
		expect(description.upsert).toBeDefined()
		expect(description.create).toBeUndefined()
	})

	it('creates (not upserts) on a brand-new phone', async () => {
		stubGenerateFreeText()
		const { orgPhoneCreate } = makeTx()

		await upsert({
			ctx,
			input: {
				operation: 'create',
				number: '+15555550100',
				countryId: 'country_test',
				orgId: 'org_test',
				description: text,
			},
		} as never)

		const [{ data }] = orgPhoneCreate.mock.calls[0] as [{ data: Record<string, unknown> }]
		const description = data.description as { create?: unknown; upsert?: unknown }
		expect(description.create).toBeDefined()
		expect(description.upsert).toBeUndefined()
	})

	it('deletes its TranslationKey (cascading to its FreeText) on clear, and cleans up its Crowdin string', async () => {
		const { orgPhoneUpdate, translationKeyDeleteTx, freeTextFindUnique } = makeTx({
			currentDescriptionId: 'freeText_old',
		})
		freeTextFindUnique.mockResolvedValue({ tsKey: { ns: 'org-data', key, crowdinId: 777 } })

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', description: '' },
		} as never)

		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.description).toEqual({ disconnect: true })
		expect(translationKeyDeleteTx).toHaveBeenCalledWith({ where: { ns_key: { ns: 'org-data', key } } })
		expect(removeSingleKeyMock).toHaveBeenCalledWith({ crowdinId: 777, isDatabaseString: true })
	})

	it('does nothing when clearing a phone that already has no description', async () => {
		const { orgPhoneUpdate, translationKeyDeleteTx } = makeTx()

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', description: '' },
		} as never)

		const [{ data }] = orgPhoneUpdate.mock.calls[0] as [{ data: Record<string, unknown> }]
		expect(data.description).toBeUndefined()
		expect(translationKeyDeleteTx).not.toHaveBeenCalled()
		expect(removeSingleKeyMock).not.toHaveBeenCalled()
	})

	it('a Crowdin cleanup failure does not fail the save - the DB write already succeeded', async () => {
		stubGenerateFreeText()
		const { orgPhoneUpdate } = makeTx({ currentDescriptionId: 'freeText_old' })
		removeSingleKeyMock.mockRejectedValueOnce(new Error('Crowdin is down'))

		await expect(
			upsert({
				ctx,
				input: { operation: 'update', id: 'orgPhone_test', orgId: 'org_test', description: text },
			} as never)
		).resolves.toBeDefined()

		expect(orgPhoneUpdate).toHaveBeenCalled()
	})
})

/**
 * Soft delete must never silently lose a description: it deactivates (TranslationKey.active: false, the same
 * flag the 2024-04-25 one-time migration used), never deletes. Restoring later just flips it back -
 * lossless.
 */
describe('orgPhone.upsert - soft delete deactivates/reactivates its description', () => {
	const ns = 'org-data'
	const key = 'org_test.orgPhone_test.description'

	it("deactivates the phone's own description when soft-deleting", async () => {
		const { translationKeyUpdateTx } = makeTx({
			currentDescriptionId: 'freeText_mine',
			currentDeleted: false,
			updatedOrgPhone: { descriptionId: 'freeText_mine' },
			txFreeTextResult: { ns, key },
		})

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', deleted: true },
		} as never)

		expect(translationKeyUpdateTx).toHaveBeenCalledWith({
			where: { ns_key: { ns, key } },
			data: { active: false },
		})
	})

	it('reactivates the description when restoring a previously-deleted phone', async () => {
		const { translationKeyUpdateTx } = makeTx({
			currentDescriptionId: 'freeText_mine',
			currentDeleted: true,
			updatedOrgPhone: { descriptionId: 'freeText_mine' },
			txFreeTextResult: { ns, key },
		})

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', deleted: false },
		} as never)

		expect(translationKeyUpdateTx).toHaveBeenCalledWith({
			where: { ns_key: { ns, key } },
			data: { active: true },
		})
	})

	it('does nothing when the deleted flag is unchanged', async () => {
		const { translationKeyUpdateTx } = makeTx({
			currentDescriptionId: 'freeText_mine',
			currentDeleted: false,
			updatedOrgPhone: { descriptionId: 'freeText_mine' },
			txFreeTextResult: { ns, key },
		})

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', deleted: false },
		} as never)

		expect(translationKeyUpdateTx).not.toHaveBeenCalled()
	})

	it('does nothing when the phone has no description to begin with', async () => {
		const { translationKeyUpdateTx } = makeTx({
			currentDescriptionId: null,
			currentDeleted: false,
			updatedOrgPhone: { descriptionId: null },
		})

		await upsert({
			ctx,
			input: { operation: 'update', id: 'orgPhone_test', deleted: true },
		} as never)

		expect(translationKeyUpdateTx).not.toHaveBeenCalled()
	})
})
