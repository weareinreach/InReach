import { describe, expect, it } from 'vitest'

import { ZCreateSchema } from './mutation.create.schema'

describe('internalNote.create schema - validation', () => {
	it('requires at least one ID link besides text', () => {
		const result = ZCreateSchema.safeParse({ text: 'a note with nothing to link to' })
		expect(result.success).toBe(false)
	})

	it('accepts a single ID link', () => {
		const result = ZCreateSchema.safeParse({ text: 'note', organizationId: 'orgn_test' })
		expect(result.success).toBe(true)
	})

	it('requires translationKey and translationNs together', () => {
		const onlyKey = ZCreateSchema.safeParse({
			text: 'note',
			organizationId: 'orgn_test',
			translationKey: 'some.key',
		})
		expect(onlyKey.success).toBe(false)

		const both = ZCreateSchema.safeParse({
			text: 'note',
			organizationId: 'orgn_test',
			translationKey: 'some.key',
			translationNs: 'namespace',
		})
		expect(both.success).toBe(true)
	})

	it('treats a whitespace-only translationKey as effectively missing, not satisfying the pair requirement', () => {
		// translationKey is whitespace-only - the per-field transform treats that as "not provided", so this
		// is really "translationNs given, translationKey not" and correctly fails the both-required rule.
		const result = ZCreateSchema.safeParse({
			text: 'note',
			organizationId: 'orgn_test',
			translationKey: '   ',
			translationNs: 'namespace',
		})
		expect(result.success).toBe(false)
	})

	it('treats whitespace-only values on BOTH translation fields as neither being provided', () => {
		const result = ZCreateSchema.parse({
			text: 'note',
			organizationId: 'orgn_test',
			translationKey: '   ',
			translationNs: '   ',
		})
		expect(result.data).not.toHaveProperty('translationKey')
		expect(result.data).not.toHaveProperty('translationNs')
	})

	it('builds the correct nested create args, dropping empty/undefined link fields', () => {
		const result = ZCreateSchema.parse({ text: 'note', organizationId: 'orgn_test' })

		expect(result.data.text).toBe('note')
		expect((result.data as { organizationId?: string }).organizationId).toBe('orgn_test')
		expect(result.data).not.toHaveProperty('orgLocationId')
		expect(result.select).toEqual({ id: true })
	})
})
