import { describe, expect, it } from 'vitest'

import { ZUpdateSchema } from './mutation.update.schema'

describe('location.update schema - plain field updates', () => {
	it('passes through plain scalar fields untouched', () => {
		const result = ZUpdateSchema.parse({ id: 'oloc_test', data: { name: 'New Name', published: true } })

		expect(result).toEqual({ where: { id: 'oloc_test' }, data: { name: 'New Name', published: true } })
	})

	it('connects countryId/govDistId when provided', () => {
		const result = ZUpdateSchema.parse({
			id: 'oloc_test',
			data: { countryId: 'ctry_test', govDistId: 'gdst_test' },
		})

		expect(result.data).toMatchObject({
			country: { connect: { id: 'ctry_test' } },
			govDist: { connect: { id: 'gdst_test' } },
		})
	})

	it('omits country/govDist connects entirely when not provided', () => {
		const result = ZUpdateSchema.parse({ id: 'oloc_test', data: { name: 'New Name' } })

		expect(result.data).not.toHaveProperty('country')
		expect(result.data).not.toHaveProperty('govDist')
	})

	it('syncs the services link array via createMany + deleteMany', () => {
		const result = ZUpdateSchema.parse({
			id: 'oloc_test',
			data: { services: ['osvc_a', 'osvc_b'] },
		})

		expect(result.data).toMatchObject({
			services: {
				createMany: {
					data: [{ serviceId: 'osvc_a' }, { serviceId: 'osvc_b' }],
					skipDuplicates: true,
				},
				deleteMany: { NOT: { serviceId: { in: ['osvc_a', 'osvc_b'] } } },
			},
		})
	})
})

describe('location.update schema - accessibility attribute handling', () => {
	/**
	 * Confirmed live: saving ANY edit from AddressDrawer on a location that had never had accessibility touched
	 * used to throw ("records ... are not connected") because `attributes.delete` was called unconditionally
	 * whenever boolean was null, even with no supplementId to delete. This is the regression test for the fix -
	 * clearing with nothing to clear is a no-op, not a delete attempt.
	 */
	it('is a no-op when clearing accessibility on a location that never had it set (no supplementId)', () => {
		const result = ZUpdateSchema.parse({
			id: 'oloc_test',
			data: { name: 'unrelated edit', accessible: { boolean: null } },
		})

		expect(result.data).not.toHaveProperty('attributes')
	})

	it('deletes the existing supplement when clearing accessibility that was previously set', () => {
		const result = ZUpdateSchema.parse({
			id: 'oloc_test',
			data: { accessible: { boolean: null, supplementId: 'atts_existing' } },
		})

		expect(result.data).toMatchObject({ attributes: { delete: { id: 'atts_existing' } } })
	})

	it('upserts (creates) a new supplement when setting accessibility for the first time', () => {
		const result = ZUpdateSchema.parse({
			id: 'oloc_test',
			data: { accessible: { boolean: true } },
		})

		expect(result.data).toMatchObject({
			attributes: {
				upsert: {
					where: { id: '' },
					create: { boolean: true },
					update: { boolean: true },
				},
			},
		})
		// Regression guard: every other AttributeSupplement creation path in the codebase explicitly
		// generates a prefixed id - this one used to fall back to Prisma's bare-cuid default, which then
		// permanently failed `prefixedId('attributeSupplement')` the next time it was submitted back.
		const create = (result.data as { attributes: { upsert: { create: { id: string } } } }).attributes.upsert
			.create
		expect(create.id).toMatch(/^atts_\w+$/)
	})

	it('upserts (updates) an existing supplement when toggling an already-set accessibility value', () => {
		const result = ZUpdateSchema.parse({
			id: 'oloc_test',
			data: { accessible: { boolean: false, supplementId: 'atts_existing' } },
		})

		expect(result.data).toMatchObject({
			attributes: {
				upsert: {
					where: { id: 'atts_existing' },
					update: { boolean: false },
				},
			},
		})
	})

	it('omits attributes entirely when accessible is not sent at all', () => {
		const result = ZUpdateSchema.parse({ id: 'oloc_test', data: { name: 'unrelated edit' } })

		expect(result.data).not.toHaveProperty('attributes')
	})
})
