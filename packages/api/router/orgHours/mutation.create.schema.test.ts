import { describe, expect, it } from 'vitest'

import { ZCreateSchema } from './mutation.create.schema'

const base = { dayIndex: 1, start: new Date(), end: new Date(), closed: false }

describe('orgHours.create schema - at least one owner field is required', () => {
	/**
	 * All three owner fields (orgLocId/orgServiceId/organizationId) used to be independently optional with no
	 * further check, so a row could be created with none of them set - an hours entry with no
	 * org/location/service to belong to at all. Not reachable through the current UI (only processDrawer is
	 * wired to the frontend, and it already validates its own entityId separately), but the
	 * orgHours.create/createMany procedures themselves had no such guard.
	 */
	it('rejects a payload with none of the three owner fields set', () => {
		const result = ZCreateSchema.safeParse(base)
		expect(result.success).toBe(false)
	})

	it('accepts a payload with only orgLocId set', () => {
		const result = ZCreateSchema.safeParse({ ...base, orgLocId: 'oloc_test' })
		expect(result.success).toBe(true)
	})

	it('accepts a payload with only orgServiceId set', () => {
		const result = ZCreateSchema.safeParse({ ...base, orgServiceId: 'osvc_test' })
		expect(result.success).toBe(true)
	})

	it('accepts a payload with only organizationId set', () => {
		const result = ZCreateSchema.safeParse({ ...base, organizationId: 'orgn_test' })
		expect(result.success).toBe(true)
	})
})
