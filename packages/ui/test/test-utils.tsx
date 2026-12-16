import { MantineProvider } from '@mantine/core'
import { render, type RenderOptions } from '@testing-library/react'
import { type ReactElement, type ReactNode } from 'react'
import { I18nextProvider } from 'react-i18next'

import { SearchStateProvider } from '~ui/providers/SearchState'
import { testTheme } from '~ui/test/testTheme'

import { testI18n } from './i18nTestInstance'

const Providers = ({ children }: { children: ReactNode }) => (
	<MantineProvider theme={testTheme} defaultColorScheme='light'>
		<I18nextProvider i18n={testI18n}>
			{/* Breadcrumb (used by ModalTitle and elsewhere) reads this context unconditionally -
			    real, self-contained provider, not worth mocking per-test. */}
			<SearchStateProvider initState={{ params: [] }}>{children}</SearchStateProvider>
		</I18nextProvider>
	</MantineProvider>
)

const customRender = (ui: ReactElement, options?: Omit<RenderOptions, 'wrapper'>) =>
	render(ui, { wrapper: Providers, ...options })

/**
 * Generic guard against a whole class of bug: a label, translation, or lookup silently falling back to its
 * own raw id/slug/key instead of a resolved display value - with no thrown error to catch it (the `gov-dist`
 * raw-slug incident this generalizes from: an empty translation resource was accepted as a successful load,
 * so `t()` returned the untranslated key, and nothing in the existing test suite ever rendered real data to
 * notice).
 *
 * Unlike `getByText('the exact expected label')`, this needs no advance knowledge of what the _correct_
 * display value is - a test only needs to know what data it fed the component. Pass every raw id/slug/tsKey
 * that went into the component's test data; none of them should ever appear as literal rendered text, because
 * internal identifiers are never meant to be user-facing. Use this as the baseline check on any component
 * that resolves a display value from an id (translations, lookups, joins) - pair it with an exact-value
 * assertion wherever the correct string is also known.
 *
 * Pass `baseElement`, not `container`, for anything that portals (Drawer, Modal, Popover, ...) - `container`
 * is only the render's own wrapper div and won't contain portaled content.
 */
export const expectNoLeakedIdentifiers = (
	container: HTMLElement,
	rawValues: readonly (string | null | undefined)[]
) => {
	const renderedText = container.textContent ?? ''
	const leaked = rawValues.filter((raw): raw is string => !!raw && renderedText.includes(raw))
	if (leaked.length) {
		throw new Error(
			`Raw identifier(s) rendered as visible text instead of a resolved label: ${leaked.join(', ')}. ` +
				'This usually means a translation/lookup silently failed and fell back to its key/id.'
		)
	}
}

export * from '@testing-library/react'
export { customRender as render }
