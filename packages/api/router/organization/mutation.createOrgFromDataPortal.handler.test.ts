import { describe, expect, it, vi } from 'vitest'

vi.mock('./lib/createOrgSuggestion', () => ({
	createOrgSuggestion: vi.fn().mockResolvedValue({ id: 'orgn_test' }),
}))

const { createOrgSuggestion } = await import('./lib/createOrgSuggestion')
const { default: createOrgFromDataPortal } = await import('./mutation.createOrgFromDataPortal.handler')

const createOrgSuggestionMock = vi.mocked(createOrgSuggestion)

describe('organization.createOrgFromDataPortal - delegates to the shared creation logic', () => {
	it('tags the org as a SYSTEM-sourced "data-portal", forwarding the staff-only description field', async () => {
		const ctx = { actorId: 'user_test' } as unknown as never
		const input = {
			countryId: 'ctry_test',
			orgName: 'Test',
			orgSlug: 'test',
			orgWebsite: 'https://x.org',
			description: 'Staff-entered description',
		}

		await createOrgFromDataPortal({ ctx, input } as never)

		expect(createOrgSuggestionMock).toHaveBeenCalledWith({
			ctx,
			input,
			sourceValue: 'data-portal',
			sourceType: 'SYSTEM',
			description: 'Staff-entered description',
		})
	})
})
