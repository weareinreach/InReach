import { describe, expect, it } from 'vitest'

import { buildUpsertData } from './buildUpsertData'

describe('buildUpsertData', () => {
	it('includes every scalar field in both the create and update branches', () => {
		const result = buildUpsertData(
			{ email: 'test@example.org', published: true },
			{ create: { organization: { connect: { id: 'orgn_test' } } }, update: { title: undefined } }
		)

		expect(result.create.email).toBe('test@example.org')
		expect(result.create.published).toBe(true)
		expect(result.update.email).toBe('test@example.org')
		expect(result.update.published).toBe(true)
	})

	it('keeps the create-only and update-only relation data separate from each other', () => {
		const result = buildUpsertData(
			{ url: 'https://example.org' },
			{
				create: { locations: { create: { orgLocationId: 'oloc_test' } } },
				update: { locations: { upsert: { where: {}, create: {}, update: {} } } },
			}
		)

		expect(result.create.locations).toEqual({ create: { orgLocationId: 'oloc_test' } })
		expect(result.update.locations).toEqual({ upsert: { where: {}, create: {}, update: {} } })
	})
})
