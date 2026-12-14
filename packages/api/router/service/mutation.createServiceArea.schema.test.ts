import { describe, expect, it } from 'vitest'

import { ZCreateServiceAreaSchema } from './mutation.createServiceArea.schema'

describe('service.createServiceArea schema - the refine must run before the transform', () => {
	/**
	 * `.refine()` used to be chained AFTER `.transform()`, so it received the already-transformed shape
	 * ({serviceArea, serviceAreaCountry, serviceAreaDist}) instead of the raw field names it actually checks
	 * for (organizationId/orgServiceId/orgLocationId, countries/districts). Its condition could never be
	 * satisfied by any input, so this endpoint rejected every single request - confirmed live via safeParse()
	 * on fully valid input. This is the regression test for the fix (refine moved before transform).
	 */
	it('accepts a valid orgService-scoped area with countries', () => {
		const result = ZCreateServiceAreaSchema.safeParse({
			orgServiceId: 'osvc_test',
			countries: ['usa'],
		})
		expect(result.success).toBe(true)
	})

	it('accepts a valid organization-scoped area with districts', () => {
		const result = ZCreateServiceAreaSchema.safeParse({
			organizationId: 'orgn_test',
			districts: ['gdst_test'],
		})
		expect(result.success).toBe(true)
	})

	it('accepts a valid orgLocation-scoped area with both countries and districts', () => {
		const result = ZCreateServiceAreaSchema.safeParse({
			orgLocationId: 'oloc_test',
			countries: ['usa'],
			districts: ['gdst_test'],
		})
		expect(result.success).toBe(true)
	})

	it('rejects input missing an owning id (organizationId/orgServiceId/orgLocationId)', () => {
		const result = ZCreateServiceAreaSchema.safeParse({ countries: ['usa'] })
		expect(result.success).toBe(false)
	})

	it('rejects input missing an area (countries/districts)', () => {
		const result = ZCreateServiceAreaSchema.safeParse({ orgServiceId: 'osvc_test' })
		expect(result.success).toBe(false)
	})

	it('rejects input with neither an owning id nor an area', () => {
		const result = ZCreateServiceAreaSchema.safeParse({})
		expect(result.success).toBe(false)
	})

	it('builds the correct nested create args on success', () => {
		const result = ZCreateServiceAreaSchema.parse({
			orgServiceId: 'osvc_test',
			countries: ['usa', 'can'],
		})

		expect(result.serviceArea.data).toMatchObject({ orgServiceId: 'osvc_test' })
		expect(result.serviceAreaCountry).toEqual([
			{ serviceAreaId: result.serviceArea.data.id, countryId: 'usa' },
			{ serviceAreaId: result.serviceArea.data.id, countryId: 'can' },
		])
		expect(result.serviceAreaDist).toBeUndefined()
	})
})
