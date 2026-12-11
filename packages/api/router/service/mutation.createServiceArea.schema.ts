import flush from 'just-flush'
import { z } from 'zod'

import { generateId, Prisma } from '@weareinreach/db'
import { prefixedId } from '~api/schemas/idPrefix'

export const ZCreateServiceAreaSchema = z
	.object({
		organizationId: prefixedId('organization').optional(),
		orgServiceId: prefixedId('orgService').optional(),
		orgLocationId: prefixedId('orgLocation').optional(),
		countries: z.string().array().optional(),
		districts: z.string().array().optional(),
	})
	// Must run before `.transform()` below - it checks for the raw field names
	// (organizationId/orgServiceId/orgLocationId, countries/districts). Chained after `.transform()`
	// instead, it received the already-transformed shape ({serviceArea, serviceAreaCountry,
	// serviceAreaDist}), whose top-level keys never matched either list - `.refine()` rejected every
	// input unconditionally, confirmed live (ZCreateServiceAreaSchema.safeParse() returned success:
	// false even for fully valid input), making this endpoint entirely unusable.
	.refine((data) => {
		const keys = Object.keys(flush(data))
		const ids = ['organizationId', 'orgServiceId', 'orgLocationId']
		const areas = ['countries', 'districts']
		return keys.some((key) => ids.includes(key)) && keys.some((key) => areas.includes(key))
	})
	.transform((parsedData) => {
		const id = generateId('serviceArea')
		const { orgLocationId, orgServiceId, organizationId } = parsedData

		const serviceAreaData = { id, orgLocationId, orgServiceId, organizationId }
		const serviceArea = Prisma.validator<Prisma.ServiceAreaCreateArgs>()({
			data: serviceAreaData,
		})

		const serviceAreaCountry: Prisma.ServiceAreaCountryUncheckedCreateInput[] | undefined = parsedData
			.countries?.length
			? parsedData.countries.map((countryId) => {
					return { serviceAreaId: id, countryId }
				})
			: undefined
		const serviceAreaDist: Prisma.ServiceAreaDistUncheckedCreateInput[] | undefined = parsedData.districts
			?.length
			? parsedData.districts.map((govDistId) => {
					return { serviceAreaId: id, govDistId }
				})
			: undefined

		return { serviceArea, serviceAreaCountry, serviceAreaDist }
	})
export type TCreateServiceAreaSchema = z.infer<typeof ZCreateServiceAreaSchema>
