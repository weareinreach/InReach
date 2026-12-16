import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { fireEvent, screen, waitFor, within } from '~ui/test/test-utils'

/**
 * Shared across Website/Email/SocialMedia(/Phone)Drawer test files - previously copy-pasted verbatim in each,
 * varying only in which field gets edited and which mock function records the save. These are genuinely the
 * same behavior under test (ServiceEditDrawer's own close/discard/shared-item-warning logic, not anything
 * field-specific), not a forced abstraction over coincidentally-similar code.
 */
interface SharedDrawerBehaviorConfig {
	/** E.g. `'WebsiteDrawer'` - used only to name the generated `describe` blocks. */
	drawerName: string
	openDrawer: () => Promise<void>
	// `any`, not a generic `<T>` - each drawer's own `setup(opts?)` has its own, differently-shaped options
	// (createNew/id/initialData/orgLocationId, some narrower than `unknown`) and return type; this shared
	// factory only ever calls it with a plain `{ initialData }` (or no args) and reads one named key back.
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	setup: (opts?: any) => { [key: string]: unknown }
	/** The accessible label of the one field these tests dirty to trigger "unsaved changes" state. */
	fieldLabel: string
	changedValue: string
	/** Key in `setup()`'s return object holding the save-mutation spy (e.g. `'upsertMutate'`). */
	mutateKey: string
}

export const describeCloseAndUnsavedChangesBehavior = ({
	drawerName,
	openDrawer,
	setup,
	fieldLabel,
	changedValue,
	mutateKey,
}: SharedDrawerBehaviorConfig) => {
	describe(`${drawerName} - close / unsaved changes`, () => {
		it('closes immediately when there are no unsaved changes', async () => {
			setup()
			await openDrawer()
			await userEvent.click(screen.getByRole('button', { name: 'Close' }))
			await waitFor(() => expect(screen.queryByRole('heading', { name: /Edit/ })).not.toBeInTheDocument())
		})

		it('shows an unsaved-changes prompt when closing a dirty form', async () => {
			setup()
			await openDrawer()
			fireEvent.change(screen.getByLabelText(fieldLabel, { exact: false }), {
				target: { value: changedValue },
			})

			await userEvent.click(screen.getByRole('button', { name: 'Close' }))

			expect(await screen.findByText('You have unsaved changes')).toBeInTheDocument()
		})

		it('Discard closes without saving', async () => {
			const result = setup()
			await openDrawer()
			fireEvent.change(screen.getByLabelText(fieldLabel, { exact: false }), {
				target: { value: changedValue },
			})
			await userEvent.click(screen.getByRole('button', { name: 'Close' }))
			await screen.findByText('You have unsaved changes')

			await userEvent.click(screen.getByRole('button', { name: 'Discard' }))

			expect(result[mutateKey]).not.toHaveBeenCalled()
			await waitFor(() => expect(screen.queryByRole('heading', { name: /Edit/ })).not.toBeInTheDocument())
		})
	})
}

/**
 * Neither of these two needs `changedValue`/`mutateKey` for the deleted-flag case, but keeping one config
 * shape across every shared factory in this file is simpler than a second, narrower interface.
 */
export const describeDeletedToggleBehavior = ({
	drawerName,
	openDrawer,
	setup,
	mutateKey,
}: SharedDrawerBehaviorConfig) => {
	describe(`${drawerName} - toggles the deleted flag`, () => {
		it('toggles the deleted flag', async () => {
			const result = setup()
			await openDrawer()

			await userEvent.click(screen.getByRole('checkbox', { name: 'Deleted' }))
			await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

			await waitFor(() => expect(result[mutateKey]).toHaveBeenCalledTimes(1))
			const mutate = result[mutateKey] as { mock: { calls: unknown[][] } }
			const [payload] = mutate.mock.calls[0] as [{ deleted: boolean }]
			expect(payload.deleted).toBe(true)
		})
	})
}

export const describeSaveDisabledUntilDirtyBehavior = ({
	drawerName,
	openDrawer,
	setup,
	fieldLabel,
	changedValue,
}: SharedDrawerBehaviorConfig) => {
	describe(`${drawerName} - save disabled until dirty`, () => {
		it('Save is disabled until the form becomes dirty', async () => {
			setup()
			await openDrawer()
			expect(screen.getByRole('button', { name: /^Save$/ })).toBeDisabled()

			fireEvent.change(screen.getByLabelText(fieldLabel, { exact: false }), {
				target: { value: changedValue },
			})
			expect(screen.getByRole('button', { name: /^Save$/ })).not.toBeDisabled()
		})
	})
}

interface SharedItemSaveWarningConfig extends SharedDrawerBehaviorConfig {
	/** E.g. `'website'`, `'email'` - used only in generated test names. */
	entityLabel: string
	/** The existing-item fixture, extended with a `locations` link, for the "linked" cases. */
	linkedInitialData: unknown
}

export const describeSharedItemSaveWarningBehavior = ({
	drawerName,
	openDrawer,
	setup,
	fieldLabel,
	changedValue,
	mutateKey,
	entityLabel,
	linkedInitialData,
}: SharedItemSaveWarningConfig) => {
	describe(`${drawerName} - shared item save warning`, () => {
		it(`warns before saving ${entityLabel.match(/^[aeiou]/i) ? 'an' : 'a'} ${entityLabel} that is linked to a location`, async () => {
			const result = setup({ initialData: linkedInitialData })
			await openDrawer()
			fireEvent.change(screen.getByLabelText(fieldLabel, { exact: false }), {
				target: { value: changedValue },
			})

			await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

			expect(await screen.findByText(/Downtown Office/)).toBeInTheDocument()
			expect(result[mutateKey]).not.toHaveBeenCalled()
		})

		it('saves once the warning is confirmed', async () => {
			const result = setup({ initialData: linkedInitialData })
			await openDrawer()
			fireEvent.change(screen.getByLabelText(fieldLabel, { exact: false }), {
				target: { value: changedValue },
			})

			await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))
			const dialog = await screen.findByRole('dialog', { name: /shared contact info/i })
			await userEvent.click(within(dialog).getByRole('button', { name: /^Save$/ }))

			await waitFor(() => expect(result[mutateKey]).toHaveBeenCalledTimes(1))
		})

		it(`does not warn when the ${entityLabel} is not linked to any location`, async () => {
			const result = setup()
			await openDrawer()
			fireEvent.change(screen.getByLabelText(fieldLabel, { exact: false }), {
				target: { value: changedValue },
			})

			await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

			await waitFor(() => expect(result[mutateKey]).toHaveBeenCalledTimes(1))
			expect(screen.queryByText(/shared contact info/i)).not.toBeInTheDocument()
		})
	})
}
