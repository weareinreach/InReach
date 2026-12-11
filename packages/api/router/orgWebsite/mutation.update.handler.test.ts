import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@weareinreach/db', () => ({
	getAuditedClient: vi.fn(),
	Prisma: { validator: () => (value: unknown) => value },
}))

const { getAuditedClient } = await import('@weareinreach/db')
const { default: update } = await import('./mutation.update.handler')

const getAuditedClientMock = vi.mocked(getAuditedClient)

const makePrisma = (currentLocationOnly: boolean | null = false) => {
	const orgWebsiteUpsert = vi.fn().mockResolvedValue({ id: 'oweb_test' })
	const orgWebsiteUpdate = vi.fn().mockResolvedValue({ id: 'oweb_test' })
	const findUnique = vi
		.fn()
		.mockResolvedValue(currentLocationOnly === null ? null : { orgLocationOnly: currentLocationOnly })
	getAuditedClientMock.mockReturnValue({
		orgWebsite: { findUnique },
		$transaction: (cb: (tx: unknown) => unknown) =>
			cb({ orgWebsite: { upsert: orgWebsiteUpsert, update: orgWebsiteUpdate } }),
	} as never)
	return { orgWebsiteUpsert, orgWebsiteUpdate }
}

const ctx = { actorId: 'user_test000000000000000000' } as unknown as never

beforeEach(() => {
	vi.clearAllMocks()
})

describe('orgWebsite.update - editing url and the location link together', () => {
	/**
	 * Editing an existing website's url together with its location/organization link used to drop the link
	 * change silently: this always goes through the upsert() call's `update` branch (the record always already
	 * exists), but that branch previously used the bare destructured `data` - which never included the computed
	 * `locations` upsert or `organization` connect. Fix: use the full computed `updateArgs.data` (same object
	 * the plain update() call below uses) so the link change isn't lost.
	 */
	it('includes the location link in the upsert update branch when url is also changing', async () => {
		const { orgWebsiteUpsert } = makePrisma()

		await update({
			ctx,
			input: { id: 'oweb_test', data: { url: 'https://new.example.org', orgLocationId: 'oloc_test' } },
		} as never)

		expect(orgWebsiteUpsert).toHaveBeenCalledTimes(1)
		const [{ update: updateData }] = orgWebsiteUpsert.mock.calls[0] as [
			{ update: { locations?: { upsert: { create: { orgLocationId: string } } } } },
		]
		expect(updateData.locations).toBeDefined()
		expect(updateData.locations?.upsert.create.orgLocationId).toBe('oloc_test')
	})

	it('includes the organization connect in the upsert update branch when url is also changing', async () => {
		const { orgWebsiteUpsert } = makePrisma()

		await update({
			ctx,
			input: { id: 'oweb_test', data: { url: 'https://new.example.org', organizationId: 'orgn_test' } },
		} as never)

		const [{ update: updateData }] = orgWebsiteUpsert.mock.calls[0] as [
			{ update: { organization?: { connect: { id: string } } } },
		]
		expect(updateData.organization).toEqual({ connect: { id: 'orgn_test' } })
	})

	/**
	 * The url itself - not just the location/org link - used to be dropped from the upsert's update branch too,
	 * for the identical reason: it was destructured out of `input.data` for the create branch and never added
	 * back for update. Editing an existing website's url silently never saved.
	 */
	it('includes the new url itself in the upsert update branch', async () => {
		const { orgWebsiteUpsert } = makePrisma()

		await update({
			ctx,
			input: { id: 'oweb_test', data: { url: 'https://new.example.org' } },
		} as never)

		const [{ update: updateData }] = orgWebsiteUpsert.mock.calls[0] as [{ update: { url?: string } }]
		expect(updateData.url).toBe('https://new.example.org')
	})

	it('still uses the plain update() path (no url change) when url is not submitted', async () => {
		const { orgWebsiteUpsert, orgWebsiteUpdate } = makePrisma()

		await update({ ctx, input: { id: 'oweb_test', data: { orgLocationId: 'oloc_test' } } } as never)

		expect(orgWebsiteUpsert).not.toHaveBeenCalled()
		expect(orgWebsiteUpdate).toHaveBeenCalledTimes(1)
	})
})

describe('orgWebsite.update - location-context enforcement', () => {
	it('rejects a location-context edit on an item that is not location-only', async () => {
		makePrisma(false)

		await expect(
			update({
				ctx,
				input: { id: 'oweb_test', data: { url: 'https://new.example.org' }, editContext: 'location' },
			} as never)
		).rejects.toMatchObject({ code: 'FORBIDDEN' })
	})

	it('allows a location-context edit on an item that is location-only', async () => {
		const { orgWebsiteUpsert } = makePrisma(true)

		await update({
			ctx,
			input: { id: 'oweb_test', data: { url: 'https://new.example.org' }, editContext: 'location' },
		} as never)

		expect(orgWebsiteUpsert).toHaveBeenCalledTimes(1)
	})

	/**
	 * This handler doubles as a create path (its own upsert() call, when url is a string) for a brand-new id -
	 * the guard must not treat "record not found yet" as a rejection, since there's nothing to protect for a
	 * record that doesn't exist yet.
	 */
	it('does not reject when the id does not exist yet (a create via this same handler)', async () => {
		const { orgWebsiteUpsert } = makePrisma(null)

		await update({
			ctx,
			input: { id: 'oweb_new', data: { url: 'https://new.example.org' }, editContext: 'location' },
		} as never)

		expect(orgWebsiteUpsert).toHaveBeenCalledTimes(1)
	})
})
