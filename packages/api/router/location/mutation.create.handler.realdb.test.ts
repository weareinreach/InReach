import dotenv from 'dotenv'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import path from 'node:path'

// Runs location.create against the real local Postgres (no Crowdin involved here - this handler has no
// translated-text field). `.env` isn't loaded by Vitest by default.
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') })

const { prisma, generateId } = await import('@weareinreach/db')
const { default: create } = await import('./mutation.create.handler')
const { ZCreateSchema } = await import('./mutation.create.schema')

let orgId: string
let actorId: string
let countryId: string
let serviceId: string
const createdLocationIds: string[] = []

beforeAll(async () => {
	const source = await prisma.source.findFirstOrThrow({ select: { id: true } })
	const user = await prisma.user.findFirstOrThrow({ select: { id: true } })
	actorId = user.id
	const country = await prisma.country.findFirstOrThrow({ select: { id: true } })
	countryId = country.id

	orgId = generateId('organization')
	await prisma.organization.create({
		data: {
			id: orgId,
			name: 'location.create realdb test org',
			slug: `test-org-${orgId.slice(-10).toLowerCase()}`,
			sourceId: source.id,
			published: true,
		},
	})

	serviceId = generateId('orgService')
	await prisma.orgService.create({ data: { id: serviceId, organization: { connect: { id: orgId } } } })
})

afterAll(async () => {
	await prisma.orgLocation.deleteMany({ where: { id: { in: createdLocationIds } } })
	await prisma.orgService.deleteMany({ where: { id: serviceId } })
	await prisma.organization.deleteMany({ where: { id: orgId } })
})

const createLocation = async (input: Record<string, unknown>) => {
	const parsedInput = ZCreateSchema.parse({ orgId, ...input })
	const result = await create({ ctx: { actorId }, input: parsedInput } as never)
	createdLocationIds.push(result.id)
	return result
}

describe('location.create - persistence', () => {
	it('creates a location with the minimal required address fields', async () => {
		const result = await createLocation({
			name: 'Minimal location',
			address: { city: 'Testville', countryId },
			addressVisibility: 'FULL',
		} as never)

		const saved = await prisma.orgLocation.findUniqueOrThrow({
			where: { id: result.id },
			select: { name: true, city: true, countryId: true, orgId: true },
		})
		expect(saved).toMatchObject({ name: 'Minimal location', city: 'Testville', countryId, orgId })
	}, 20000)

	it('persists optional address fields and coordinates when provided', async () => {
		const result = await createLocation({
			name: 'Full address location',
			address: {
				city: 'Testville',
				countryId,
				street1: '123 Main St',
				street2: 'Suite 4',
				postCode: '12345',
				longitude: -90.1994,
				latitude: 38.627,
			},
			addressVisibility: 'FULL',
		} as never)

		const saved = await prisma.orgLocation.findUniqueOrThrow({
			where: { id: result.id },
			select: { street1: true, street2: true, postCode: true, longitude: true, latitude: true, geoWKT: true },
		})
		expect(saved.street1).toBe('123 Main St')
		expect(saved.street2).toBe('Suite 4')
		expect(saved.postCode).toBe('12345')
		expect(saved.longitude).toBeCloseTo(-90.1994)
		expect(saved.latitude).toBeCloseTo(38.627)
		expect(saved.geoWKT).toBeTruthy()
	}, 20000)

	it('treats an empty-string optional address field the same as not provided (stays null)', async () => {
		const result = await createLocation({
			name: 'Empty optional fields location',
			address: { city: 'Testville', countryId, street1: '', postCode: '' },
			addressVisibility: 'FULL',
		} as never)

		const saved = await prisma.orgLocation.findUniqueOrThrow({
			where: { id: result.id },
			select: { street1: true, postCode: true },
		})
		expect(saved.street1).toBeNull()
		expect(saved.postCode).toBeNull()
	}, 20000)

	it('links the provided services on create', async () => {
		const result = await createLocation({
			name: 'Location with service link',
			address: { city: 'Testville', countryId },
			addressVisibility: 'FULL',
			services: [serviceId],
		} as never)

		const links = await prisma.orgLocationService.findMany({ where: { orgLocationId: result.id } })
		expect(links).toHaveLength(1)
		expect(links[0]?.serviceId).toBe(serviceId)
	}, 20000)

	it('creates with no linked services/emails/phones when none are provided', async () => {
		const result = await createLocation({
			name: 'Location with no links',
			address: { city: 'Testville', countryId },
			addressVisibility: 'FULL',
		} as never)

		const links = await prisma.orgLocationService.findMany({ where: { orgLocationId: result.id } })
		expect(links).toHaveLength(0)
	}, 20000)
})
