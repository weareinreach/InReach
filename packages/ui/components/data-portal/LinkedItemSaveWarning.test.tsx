import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { render, screen, within } from '~ui/test/test-utils'

import { LinkedItemSaveWarningModal, useLinkedItemSaveWarning } from './LinkedItemSaveWarning'

const TestHarness = ({
	locations,
	onSave,
}: {
	locations: Array<{ location: { name: string | null } }> | undefined
	onSave: () => void
}) => {
	const { opened, locationNames, guardedSave, confirm, cancel } = useLinkedItemSaveWarning(locations)
	return (
		<>
			<button onClick={() => guardedSave(onSave)}>Save</button>
			<LinkedItemSaveWarningModal
				opened={opened}
				locationNames={locationNames}
				onConfirm={confirm}
				onCancel={cancel}
			/>
		</>
	)
}

describe('useLinkedItemSaveWarning / LinkedItemSaveWarningModal', () => {
	it('saves immediately with no warning when the item is not linked to any location', async () => {
		const user = userEvent.setup()
		const onSave = vi.fn()
		render(<TestHarness locations={[]} onSave={onSave} />)

		await user.click(screen.getByRole('button', { name: 'Save' }))

		expect(onSave).toHaveBeenCalledTimes(1)
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
	})

	it('shows a confirmation naming the location before saving when linked', async () => {
		const user = userEvent.setup()
		const onSave = vi.fn()
		render(<TestHarness locations={[{ location: { name: 'Downtown Office' } }]} onSave={onSave} />)

		await user.click(screen.getByRole('button', { name: 'Save' }))

		expect(onSave).not.toHaveBeenCalled()
		expect(await screen.findByText(/Downtown Office/)).toBeInTheDocument()
	})

	it('only calls save after the warning is confirmed', async () => {
		const user = userEvent.setup()
		const onSave = vi.fn()
		render(<TestHarness locations={[{ location: { name: 'Downtown Office' } }]} onSave={onSave} />)

		await user.click(screen.getByRole('button', { name: 'Save' }))
		const dialog = await screen.findByRole('dialog')
		await user.click(within(dialog).getByRole('button', { name: 'Save' }))

		expect(onSave).toHaveBeenCalledTimes(1)
	})

	it('does not save when the warning is cancelled', async () => {
		const user = userEvent.setup()
		const onSave = vi.fn()
		render(<TestHarness locations={[{ location: { name: 'Downtown Office' } }]} onSave={onSave} />)

		await user.click(screen.getByRole('button', { name: 'Save' }))
		await screen.findByRole('dialog')
		await user.click(screen.getByRole('button', { name: 'Cancel' }))

		expect(onSave).not.toHaveBeenCalled()
	})

	it('lists multiple linked locations by name', async () => {
		const user = userEvent.setup()
		render(
			<TestHarness
				locations={[{ location: { name: 'Downtown Office' } }, { location: { name: 'Westside Clinic' } }]}
				onSave={vi.fn()}
			/>
		)

		await user.click(screen.getByRole('button', { name: 'Save' }))

		expect(await screen.findByText(/Downtown Office, Westside Clinic/)).toBeInTheDocument()
	})
})
