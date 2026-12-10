import { describe, expect, it, vi } from 'vitest'

vi.mock('./lib/createOrgSuggestion', () => ({
	createOrgSuggestion: vi.fn().mockResolvedValue({ id: 'orgn_test' }),
}))

const { createOrgSuggestion } = await import('./lib/createOrgSuggestion')
const { default: createNewSuggestion } = await import('./mutation.createNewSuggestion.handler')

const createOrgSuggestionMock = vi.mocked(createOrgSuggestion)

describe('organization.createNewSuggestion - delegates to the shared creation logic', () => {
	it('tags the org as a USER-sourced "suggestion", with no description field', async () => {
		const ctx = { actorId: 'user_test' } as unknown as never
		const input = { countryId: 'ctry_test', orgName: 'Test', orgSlug: 'test', orgWebsite: 'https://x.org' }

		await createNewSuggestion({ ctx, input } as never)

		expect(createOrgSuggestionMock).toHaveBeenCalledWith({
			ctx,
			input,
			sourceValue: 'suggestion',
			sourceType: 'USER',
		})
	})
})
