import { describe, expect, it } from 'vitest'

import { assertEditableFromContext } from './assertEditableFromContext'

describe('assertEditableFromContext', () => {
	it('throws FORBIDDEN when a location-context edit targets a non-location-only item', () => {
		expect(() => assertEditableFromContext('location', false)).toThrowError(
			expect.objectContaining({ code: 'FORBIDDEN' })
		)
	})

	it('allows a location-context edit on a location-only item', () => {
		expect(() => assertEditableFromContext('location', true)).not.toThrow()
	})

	it('allows an org-context edit regardless of locationOnly', () => {
		expect(() => assertEditableFromContext('org', false)).not.toThrow()
		expect(() => assertEditableFromContext('org', true)).not.toThrow()
	})

	it('allows an edit with no context specified (every existing real call site)', () => {
		expect(() => assertEditableFromContext(undefined, false)).not.toThrow()
	})
})
