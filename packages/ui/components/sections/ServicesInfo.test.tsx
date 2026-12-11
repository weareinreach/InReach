import { type ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { transformer } from '@weareinreach/util/transformer'
import { testI18n } from '~ui/test/i18nTestInstance'
import { render, screen } from '~ui/test/test-utils'

vi.mock('next/router', () => ({
	useRouter: () => ({ isReady: true, query: { slug: 'mock-org-slug' } }),
}))

vi.mock('~ui/hooks/useEditMode', () => ({
	useEditMode: () => ({ isEditMode: false }),
}))

vi.mock('~ui/hooks/useScreenSize', () => ({
	useScreenSize: () => ({ isMobile: false }),
}))

// Display mode (isEditMode: false) never renders ServiceEditDrawer/DuplicateServiceModal - only
// ServiceModal, which this stands in for as a plain passthrough so the row's own content (the part
// under test) is what actually renders, not that modal's internals.
vi.mock('~ui/modals/Service', () => ({
	ServiceModal: ({ children }: ComponentProps<'div'>) => <div>{children}</div>,
}))

vi.mock('~ui/lib/trpcClient', () => ({
	trpc: {
		organization: { getIdFromSlug: { useQuery: vi.fn() } },
		service: { forServiceInfoCard: { useQuery: vi.fn() } },
		useUtils: vi.fn(),
	},
}))

const { trpc } = await import('~ui/lib/trpcClient')
const { ServicesInfoCard } = await import('./ServicesInfo')

const getIdFromSlugMock = vi.mocked(trpc.organization.getIdFromSlug.useQuery)
const forServiceInfoCardMock = vi.mocked(trpc.service.forServiceInfoCard.useQuery)
const useUtilsMock = vi.mocked(trpc.useUtils)

const ORG_ID = 'organization_test'

const baseService = {
	id: 'orgService_1',
	serviceCategories: ['housing'],
	offersRemote: false,
	published: true,
	deleted: false,
	serviceName: { tsNs: ORG_ID, tsKey: 'orgService_1.name', defaultText: 'The English source service name.' },
}

const setup = (services: (typeof baseService)[]) => {
	getIdFromSlugMock.mockReturnValue({ data: { id: ORG_ID }, isLoading: false } as never)
	forServiceInfoCardMock.mockReturnValue({ data: services, isLoading: false } as never)
	useUtilsMock.mockReturnValue({ service: { forServiceModal: { prefetch: vi.fn() } } } as never)

	return render(<ServicesInfoCard parentId={ORG_ID} />)
}

describe('ServicesInfoCard', () => {
	it('shows a loading skeleton while the query is pending', () => {
		getIdFromSlugMock.mockReturnValue({ data: { id: ORG_ID }, isLoading: false } as never)
		forServiceInfoCardMock.mockReturnValue({ data: undefined, isLoading: true } as never)
		useUtilsMock.mockReturnValue({ service: { forServiceModal: { prefetch: vi.fn() } } } as never)

		const { container } = render(<ServicesInfoCard parentId={ORG_ID} />)

		expect(container.querySelector('.mantine-Skeleton-root')).toBeInTheDocument()
	})

	it('renders the service name (English source) once loaded', () => {
		setup([baseService])

		expect(screen.getByText('The English source service name.')).toBeInTheDocument()
	})

	describe('service name translation (locale accuracy)', () => {
		afterEach(async () => {
			testI18n.removeResourceBundle('es', ORG_ID)
			await testI18n.changeLanguage('en')
		})

		it('falls back to the English source text when no translation exists for the active locale', async () => {
			await testI18n.changeLanguage('es')
			setup([baseService])

			expect(await screen.findByText('The English source service name.')).toBeInTheDocument()
		})

		it('shows the real translated text when one exists for the active locale, not the English fallback', async () => {
			testI18n.addResourceBundle('es', ORG_ID, { 'orgService_1.name': 'El nombre real en español.' })
			await testI18n.changeLanguage('es')
			setup([baseService])

			expect(await screen.findByText('El nombre real en español.')).toBeInTheDocument()
			expect(screen.queryByText('The English source service name.')).not.toBeInTheDocument()
		})
	})
})

// Confirms the transformer round-trip (stringify/parse) ServicesInfoCard uses to dedupe services by
// category set doesn't itself corrupt the fields under test above.
describe('ServicesInfoCard - transformer round-trip', () => {
	it('preserves serviceName through stringify/parse unchanged', () => {
		const roundTripped = transformer.parse<typeof baseService.serviceName>(
			transformer.stringify(baseService.serviceName)
		)
		expect(roundTripped).toEqual(baseService.serviceName)
	})
})
