import { MantineProvider } from '@mantine/core'
import { render as rtlRender } from '@testing-library/react'
import { type ReactNode } from 'react'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it, vi } from 'vitest'

import { SearchStateProvider } from '~ui/providers/SearchState'
import { testI18n } from '~ui/test/i18nTestInstance'
import { screen } from '~ui/test/test-utils'
import { testTheme } from '~ui/test/testTheme'

import { SortResults } from './SortResults'

vi.mock('next/router', () => ({
	useRouter: () => ({ locale: 'en', query: {}, push: vi.fn(), replace: vi.fn() }),
}))

vi.mock('~ui/lib/trpcClient', () => ({
	trpc: {
		organization: {
			getCommunityFocusOptions: { useQuery: vi.fn(() => ({ data: [], isLoading: false })) },
			searchName: { useQuery: vi.fn(() => ({ data: undefined })) },
		},
		geo: {
			autocomplete: { useQuery: vi.fn(() => ({ data: undefined })) },
			geoByPlaceId: { useQuery: vi.fn(() => ({ data: undefined })) },
		},
	},
}))

const loadingManager = { isLoading: false, setLoading: vi.fn() }

const renderSortResults = (props: Partial<Parameters<typeof SortResults>[0]> = {}) => {
	const Wrapper = ({ children }: { children: ReactNode }) => (
		<MantineProvider theme={testTheme} defaultColorScheme='light'>
			<I18nextProvider i18n={testI18n}>
				<SearchStateProvider initState={{ params: [] }}>{children}</SearchStateProvider>
			</I18nextProvider>
		</MantineProvider>
	)
	return rtlRender(
		<SortResults resultCount={10} loadingManager={loadingManager} {...props}>
			Sort results
		</SortResults>,
		{ wrapper: Wrapper }
	)
}

describe('SortResults', () => {
	it('10.3: resultCount === 0 disables the button on its own, regardless of whether the caller passes `disabled`', () => {
		// Filters remain changeable with zero results (a separate control, unaffected by this) - there's
		// just nothing to sort yet. One of the two real call sites (apps/app's main search page) never
		// passed `disabled={resultCount === 0}` itself, so this is enforced inside the component instead
		// of relying on every caller to remember it.
		renderSortResults({ resultCount: 0 })

		expect(screen.getByRole('button', { name: 'Sort results' })).toBeDisabled()
	})

	it('10.3b: a caller-provided disabled={true} still disables the button even with results present', () => {
		renderSortResults({ resultCount: 10, disabled: true })

		expect(screen.getByRole('button', { name: 'Sort results' })).toBeDisabled()
	})

	it('10.3c: results present and no explicit disabled prop - button is enabled', () => {
		renderSortResults({ resultCount: 10 })

		expect(screen.getByRole('button', { name: 'Sort results' })).not.toBeDisabled()
	})
})
