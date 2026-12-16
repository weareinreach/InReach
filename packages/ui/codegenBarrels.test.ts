import { describe, expect, it } from 'vitest'

import { checkCodegenBarrels } from '@weareinreach/eslint-config/checkCodegenBarrels'

/**
 * See packages/api/codegenBarrels.test.ts for why this exists - a real codegen-managed barrel in this repo
 * silently missed two exports for several commits, and the `eslint --cache` run meant to catch it kept
 * replaying a stale "pass" instead. This check never uses that cache.
 */
describe('codegen-managed barrel files', () => {
	it('every barrel is current with what the barrel preset would generate for it', async () => {
		const violations = await checkCodegenBarrels(__dirname)
		expect(violations).toEqual([])
	}, 20000)
})
