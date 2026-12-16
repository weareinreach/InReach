import dotenv from 'dotenv'
import dotenvExpand from 'dotenv-expand'

import path from 'node:path'

/**
 * Shared setup every `tests/crud` spec that builds its own throwaway org/location fixture needs: `.env` isn't
 * loaded by Playwright's own process the way it is inside `next dev` - needed since these files import
 * `@weareinreach/db` directly to build/tear down their own fixtures. `override: true` is required -
 * `apps/app/.env` has its own placeholder `DB_DIRECT_URL` that gets loaded first, and dotenv doesn't replace
 * an already-set var by default. `dotenv-expand` is required too - the root `.env`'s
 * `DB_DIRECT_URL=$DATABASE_URL` is shell-style interpolation dotenv alone doesn't resolve.
 *
 * The loader exposes `@weareinreach/db`'s named exports only under `.default`, unlike vitest's loader (where
 * `const { prisma } = await import('@weareinreach/db')` works directly) - a CJS/ESM interop difference
 * specific to how Playwright's test transform resolves this package.
 */
export const loadDbModule = async () => {
	dotenvExpand.expand(dotenv.config({ path: path.resolve(__dirname, '../../../../../.env'), override: true }))
	const dbModule = (await import('@weareinreach/db')) as unknown as {
		default: typeof import('@weareinreach/db')
	}
	return dbModule.default
}

export type DbModule = Awaited<ReturnType<typeof loadDbModule>>

interface CreateOrgAndLocationOptions {
	/** Prefixed to a slice of the generated org id to build a unique, readable slug. */
	slugPrefix: string
	orgName: string
	locationName: string
}

/**
 * Only `prisma`/`generateId` - narrower than `DbModule` so callers can pass just those two (destructured from
 * their own file-level `let` bindings) instead of the full module object.
 */
type PrismaAndGenerateId = Pick<DbModule, 'prisma' | 'generateId'>

/** Creates a real, throwaway, published org + location - the baseline fixture most `tests/crud` specs need. */
export const createTestOrgAndLocation = async (
	db: PrismaAndGenerateId,
	{ slugPrefix, orgName, locationName }: CreateOrgAndLocationOptions
) => {
	const source = await db.prisma.source.findFirstOrThrow({ select: { id: true } })
	const country = await db.prisma.country.findFirstOrThrow({ select: { id: true } })

	const orgId = db.generateId('organization')
	const orgSlug = `${slugPrefix}-${orgId.slice(-10).toLowerCase()}`
	await db.prisma.organization.create({
		data: { id: orgId, name: orgName, slug: orgSlug, sourceId: source.id, published: true },
	})

	const locationId = db.generateId('orgLocation')
	await db.prisma.orgLocation.create({
		data: {
			id: locationId,
			name: locationName,
			city: 'Testville',
			country: { connect: { id: country.id } },
			addressVisibility: 'FULL',
			organization: { connect: { id: orgId } },
		},
	})

	return { orgId, orgSlug, locationId, countryId: country.id }
}

/**
 * Combines `loadDbModule` + `createTestOrgAndLocation` into the single call every spec's `beforeAll` - each
 * needs `prisma`/`generateId` on its own file-level bindings too (for everything the rest of the file does
 * beyond this baseline fixture), so this still returns the full `DbModule` merged with the created ids,
 * rather than hiding `prisma`/`generateId` away.
 */
export const setupTestOrgAndLocation = async (options: CreateOrgAndLocationOptions) => {
	const db = await loadDbModule()
	const created = await createTestOrgAndLocation(db, options)
	return { ...db, ...created }
}

/**
 * Tears down what `createTestOrgAndLocation` created. Call this last in a file's own `afterAll` - after
 * deleting anything else the file created that references the location/org (phones, emails, services, ...).
 */
export const cleanupTestOrgAndLocation = async (
	db: Pick<DbModule, 'prisma'>,
	{ orgId, locationId }: { orgId: string; locationId: string }
) => {
	await db.prisma.orgLocation.deleteMany({ where: { id: locationId } })
	await db.prisma.organization.deleteMany({ where: { id: orgId } })
}
