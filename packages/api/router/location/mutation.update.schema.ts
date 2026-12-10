import { z } from 'zod'

import { generateId, Geometry, Prisma } from '@weareinreach/db'
import * as PrismaEnums from '@weareinreach/db/enums'
import { allAttributes } from '@weareinreach/db/generated/allAttributes'
import { prefixedId } from '~api/schemas/idPrefix'

export const ZUpdateSchema = z
	.object({
		id: prefixedId('orgLocation'),
		data: z
			.object({
				name: z.string(),
				street1: z.string().nullish(),
				street2: z.string().nullish(),
				city: z.string(),
				postCode: z.string().nullable(),
				primary: z.boolean(),
				mailOnly: z.boolean(),
				longitude: z.number().nullable(),
				latitude: z.number().nullable(),
				geoJSON: Geometry,
				geoWKT: z.string().nullable(),
				published: z.boolean(),
				deleted: z.boolean(),
				checkMigration: z.boolean(),
				accessible: z.object({
					supplementId: prefixedId('attributeSupplement').optional(),
					boolean: z.boolean().nullish(),
				}),
				countryId: prefixedId('country').nullable(),
				govDistId: prefixedId('govDist').nullable(),
				services: z.string().array(),
				addressVisibility: z.nativeEnum(PrismaEnums.AddressVisibility),
			})
			.partial(),
	})
	.transform(({ id, data }) => {
		const { accessible, countryId, govDistId, services, ...rest } = data

		const accessibleAttrId = allAttributes.find(({ tag }) => tag === 'wheelchair-accessible')?.id

		const updateAccessibility = accessible?.boolean !== undefined && accessibleAttrId

		// Clearing (boolean: null) only makes sense when there's actually a supplement to delete - a
		// location that's never had this attribute set has no supplementId, and `attributes.delete`
		// throws ("not connected") rather than no-op'ing on a nonexistent id. Confirmed live: this broke
		// saving ANY edit from AddressDrawer on a location that had never had accessibility touched, since
		// the whole `data.accessible` sub-object (defaulting to {boolean: null}) is always submitted
		// alongside unrelated address fields.
		const attributes =
			accessible?.boolean !== null
				? {
						attributes: {
							upsert: {
								where: { id: accessible?.supplementId ?? '' },
								create: {
									// Every other AttributeSupplement creation path in the codebase
									// (organization/service/duplicate) explicitly generates a prefixed id -
									// this one didn't, so Prisma fell back to a bare cuid default. That id
									// then permanently failed this same schema's own
									// `prefixedId('attributeSupplement')` check on `supplementId` the next
									// time it was submitted back, server-rejecting (tRPC input validation)
									// every subsequent save of the location, not just this attribute -
									// confirmed live against the real DB.
									id: generateId('attributeSupplement'),
									attribute: { connect: { id: accessibleAttrId } },
									boolean: accessible?.boolean,
								},
								update: {
									boolean: accessible?.boolean,
								},
							},
						},
					}
				: accessible.supplementId
					? { attributes: { delete: { id: accessible.supplementId } } }
					: {}

		return Prisma.validator<Prisma.OrgLocationUpdateArgs>()({
			where: { id },
			data: {
				...rest,
				...(updateAccessibility ? attributes : {}),
				...(countryId
					? {
							country: { connect: { id: countryId } },
						}
					: {}),
				...(govDistId
					? {
							govDist: { connect: { id: govDistId } },
						}
					: {}),
				...(services
					? {
							services: {
								createMany: { data: services.map((serviceId) => ({ serviceId })), skipDuplicates: true },
								deleteMany: { NOT: { serviceId: { in: services } } },
							},
						}
					: {}),
			},
		})
	})
export type TUpdateSchema = z.infer<typeof ZUpdateSchema>
