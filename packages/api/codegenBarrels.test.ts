import { describe, expect, it } from 'vitest'

import { checkCodegenBarrels } from '@weareinreach/eslint-config/checkCodegenBarrels'

/**
 * Regression coverage for a real bug (2026-12-11): `lib/index.ts`'s codegen-managed barrel silently missed
 * two real exports (`assertEditableFromContext`, `buildUpsertData`) for several commits - `pnpm lint`'s own
 * `codegen/codegen` rule would have caught it, but a stale `eslint --cache` kept replaying a "pass" from
 * before those files existed, since adding a sibling file doesn't change the barrel file's own content/hash.
 * This check doesn't use that cache at all, so it can't be fooled the same way - see
 * @weareinreach/eslint-config/checkCodegenBarrels.js for the full mechanism.
 */
describe('codegen-managed barrel files', () => {
	it('every barrel is current with what the barrel preset would generate for it', async () => {
		const violations = await checkCodegenBarrels(__dirname)
		expect(violations).toEqual([])
	}, 20000)
})
