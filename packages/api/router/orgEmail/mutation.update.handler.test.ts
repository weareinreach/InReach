import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
	generateNestedFreeTextUpsert: vi.fn(() => ({
		upsert: {
			create: { tsKey: { create: { key: 'k', text: 't' } } },
			update: { tsKey: { update: { text: 't' } } },
		},
	})),
}))
vi.mock('@weareinreach/crowdin/api', () => ({
	buildContextUrl: vi.fn(),
	syncDatabaseStringIfChanged: vi.fn(),
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: update } = await import('./mutation.update.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

beforeEach(() => {
	vi.clearAllMocks()
})

describe('orgEmail.update - editing an existing email', () => {
	/**
	 * `email` was destructured out of the input for the create branch and never added back for update - editing
	 * an existing email's address through the upsert() call's update branch (the one that always runs, since
	 * the record already exists) silently never saved, with no error.
	 */
	it('includes the new email address in the upsert update branch', async () => {
		const orgEmailUpsert = vi.fn().mockResolvedValue({ id: 'oeml_test', description: null })
		getAuditedClientMock.mockReturnValue({
			organization: { findUniqueOrThrow: vi.fn().mockResolvedValue({ slug: 'test-org' }) },
			orgEmail: {
				findUnique: vi.fn().mockResolvedValue({ locationOnly: false, descriptionId: null }),
				upsert: orgEmailUpsert,
			},
			$transaction: (cb: (tx: unknown) => unknown) =>
				cb({ orgEmail: { upsert: orgEmailUpsert, findUnique: vi.fn().mockResolvedValue(null) } }),
		} as never)

		await update({
			ctx,
			input: { id: 'oeml_test', orgId: 'orgn_test', email: 'changed@example.org' },
		} as never)

		expect(orgEmailUpsert).toHaveBeenCalledTimes(1)
		const [{ update: updateData }] = orgEmailUpsert.mock.calls[0] as [{ update: { email?: string } }]
		expect(updateData.email).toBe('changed@example.org')
	})

	it('does not call upsert at all when no email change is submitted', async () => {
		const orgEmailUpdate = vi.fn().mockResolvedValue({ id: 'oeml_test', description: null })
		getAuditedClientMock.mockReturnValue({
			orgEmail: { findUnique: vi.fn().mockResolvedValue({ locationOnly: false, descriptionId: null }) },
			$transaction: (cb: (tx: unknown) => unknown) =>
				cb({ orgEmail: { update: orgEmailUpdate, findUnique: vi.fn().mockResolvedValue(null) } }),
		} as never)

		await update({ ctx, input: { id: 'oeml_test', orgId: 'orgn_test', firstName: 'Jane' } } as never)

		expect(orgEmailUpdate).toHaveBeenCalledTimes(1)
		const [{ data }] = orgEmailUpdate.mock.calls[0] as [{ data: { firstName?: string } }]
		expect(data.firstName).toBe('Jane')
	})
})

describe('orgEmail.update - location-context enforcement', () => {
	it('rejects a location-context edit on an item that is not location-only', async () => {
		getAuditedClientMock.mockReturnValue({
			orgEmail: { findUnique: vi.fn().mockResolvedValue({ locationOnly: false }) },
		} as never)

		await expect(
			update({
				ctx,
				input: { id: 'oeml_test', orgId: 'orgn_test', firstName: 'Jane', editContext: 'location' },
			} as never)
		).rejects.toMatchObject({ code: 'FORBIDDEN' })
	})

	it('allows a location-context edit on an item that is location-only', async () => {
		const orgEmailUpdate = vi.fn().mockResolvedValue({ id: 'oeml_test', description: null })
		getAuditedClientMock.mockReturnValue({
			orgEmail: { findUnique: vi.fn().mockResolvedValue({ locationOnly: true, descriptionId: null }) },
			$transaction: (cb: (tx: unknown) => unknown) =>
				cb({ orgEmail: { update: orgEmailUpdate, findUnique: vi.fn().mockResolvedValue(null) } }),
		} as never)

		await update({
			ctx,
			input: { id: 'oeml_test', orgId: 'orgn_test', firstName: 'Jane', editContext: 'location' },
		} as never)

		expect(orgEmailUpdate).toHaveBeenCalledTimes(1)
	})

	/**
	 * This handler doubles as a create path (its own upsert() call) for a brand-new id - the guard must not
	 * treat "record not found yet" as a rejection, since there's nothing to protect for a record that doesn't
	 * exist yet.
	 */
	it('does not reject when the id does not exist yet (a create via this same handler)', async () => {
		const orgEmailUpsert = vi.fn().mockResolvedValue({ id: 'oeml_new', description: null })
		getAuditedClientMock.mockReturnValue({
			organization: { findUniqueOrThrow: vi.fn().mockResolvedValue({ slug: 'test-org' }) },
			orgEmail: {
				findUnique: vi.fn().mockResolvedValue(null),
				upsert: orgEmailUpsert,
			},
			$transaction: (cb: (tx: unknown) => unknown) =>
				cb({ orgEmail: { upsert: orgEmailUpsert, findUnique: vi.fn().mockResolvedValue(null) } }),
		} as never)

		await update({
			ctx,
			input: { id: 'oeml_new', orgId: 'orgn_test', email: 'new@example.org', editContext: 'location' },
		} as never)

		expect(orgEmailUpsert).toHaveBeenCalledTimes(1)
	})
})
