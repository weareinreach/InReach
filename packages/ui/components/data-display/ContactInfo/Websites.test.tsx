import { afterEach, describe, expect, it, vi } from 'vitest'

import { testI18n } from '~ui/test/i18nTestInstance'
import { render, screen } from '~ui/test/test-utils'

vi.mock('next/router', () => ({
	useRouter: () => ({ query: { slug: 'mock-org-slug' }, pathname: '', push: vi.fn() }),
}))

vi.mock('@weareinreach/db/lib/idGen', async (importOriginal) => ({
	...(await importOriginal<typeof import('@weareinreach/db/lib/idGen')>()),
	isIdFor: (table: string, id: string) => id.startsWith(`${table}_`),
	generateId: (prefix: string) => `${prefix}_generated`,
}))

vi.mock('~ui/lib/trpcClient', () => ({
	trpc: {
		organization: { getIdFromSlug: { useQuery: vi.fn() } },
		orgWebsite: {
			forContactInfoEdit: { useQuery: vi.fn() },
			getLinkOptions: { useQuery: vi.fn() },
			locationLink: { useMutation: vi.fn() },
			forEditDrawer: { useQuery: vi.fn() },
			upsert: { useMutation: vi.fn() },
		},
		useUtils: vi.fn(),
	},
}))

const { trpc } = await import('~ui/lib/trpcClient')
const { Websites } = await import('./Websites')

const getIdFromSlugMock = vi.mocked(trpc.organization.getIdFromSlug.useQuery)
const forContactInfoEditMock = vi.mocked(trpc.orgWebsite.forContactInfoEdit.useQuery)
const getLinkOptionsMock = vi.mocked(trpc.orgWebsite.getLinkOptions.useQuery)
const locationLinkMutationMock = vi.mocked(trpc.orgWebsite.locationLink.useMutation)
const forEditDrawerMock = vi.mocked(trpc.orgWebsite.forEditDrawer.useQuery)
const upsertMutationMock = vi.mocked(trpc.orgWebsite.upsert.useMutation)
const useUtilsMock = vi.mocked(trpc.useUtils)

const ORG_ID = 'organization_test'

const setup = (websites: Record<string, unknown>[]) => {
	getIdFromSlugMock.mockReturnValue({ data: { id: ORG_ID }, isLoading: false } as never)
	forContactInfoEditMock.mockReturnValue({ data: websites, isLoading: false } as never)
	getLinkOptionsMock.mockReturnValue({ data: [], isLoading: false } as never)
	locationLinkMutationMock.mockReturnValue({ mutate: vi.fn(), isPending: false } as never)
	// Fallback stubs so the nested, closed <WebsiteDrawer createNew> trigger this component always
	// renders doesn't crash - none of these tests interact with it directly.
	forEditDrawerMock.mockReturnValue({ data: null, isFetching: false } as never)
	upsertMutationMock.mockReturnValue({ mutate: vi.fn(), isPending: false } as never)
	useUtilsMock.mockReturnValue({
		orgWebsite: {
			forContactInfoEdit: { invalidate: vi.fn(), setData: vi.fn() },
			forContactInfo: { invalidate: vi.fn() },
			forEditDrawer: { invalidate: vi.fn() },
			getLinkOptions: { invalidate: vi.fn() },
		},
	} as never)

	return render(<Websites edit parentId='organization_test' />)
}

const baseWebsite = {
	id: 'orgWebsite_1',
	url: 'https://example.org',
	published: true,
	deleted: false,
	linkedFromOrg: false,
}

/**
 * Regression coverage for a real bug: WebsitesEdit's description translation used to pass `defaultText`
 * instead of i18next's real `defaultValue` option - an unrecognized option i18next silently ignores - so a
 * website description with no translation yet for the active locale would NOT fall back to the English source
 * text (fixed in Websites.tsx). This also covers the correct, positive case: when a real translation for the
 * active locale does exist, it's shown instead of the English source.
 */
describe('WebsitesEdit - description translation (locale accuracy)', () => {
	afterEach(async () => {
		testI18n.removeResourceBundle('es', ORG_ID)
		await testI18n.changeLanguage('en')
	})

	it('shows the English source text as a fallback when no translation exists for the active locale', async () => {
		await testI18n.changeLanguage('es')
		setup([{ ...baseWebsite, description: { key: 'websiteDesc_1', defaultText: 'The real description.' } }])

		expect(await screen.findByText('The real description.')).toBeInTheDocument()
	})

	it('shows the real translated text when one exists for the active locale, not the English fallback', async () => {
		testI18n.addResourceBundle('es', ORG_ID, { websiteDesc_1: 'La descripción real en español.' })
		await testI18n.changeLanguage('es')
		setup([{ ...baseWebsite, description: { key: 'websiteDesc_1', defaultText: 'The real description.' } }])

		expect(await screen.findByText('La descripción real en español.')).toBeInTheDocument()
		expect(screen.queryByText('The real description.')).not.toBeInTheDocument()
	})
})
