import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import {
	describeCloseAndUnsavedChangesBehavior,
	describeSharedItemSaveWarningBehavior,
} from '~ui/components/data-portal/sharedDrawerTests'
import { fireEvent, render, screen, waitFor } from '~ui/test/test-utils'

const routerState: { query: Record<string, string> } = { query: {} }

vi.mock('next/router', () => ({
	useRouter: () => ({ query: routerState.query, pathname: '', push: vi.fn() }),
}))

vi.mock('~ui/hooks/useOrgInfo', () => ({
	useOrgInfo: () => ({ id: 'organization_test', slug: 'mock-org-slug' }),
}))

vi.mock('~ui/lib/trpcClient', () => ({
	trpc: {
		orgEmail: {
			forEditDrawer: { useQuery: vi.fn() },
			update: { useMutation: vi.fn() },
			locationLink: { useMutation: vi.fn() },
		},
		useUtils: vi.fn(),
	},
}))

const { trpc } = await import('~ui/lib/trpcClient')
const { EmailDrawer } = await import('./index')

const forEditDrawerMock = vi.mocked(trpc.orgEmail.forEditDrawer.useQuery)
const updateMutationMock = vi.mocked(trpc.orgEmail.update.useMutation)
const locationLinkMutationMock = vi.mocked(trpc.orgEmail.locationLink.useMutation)
const useUtilsMock = vi.mocked(trpc.useUtils)

const utilsStub = {
	orgEmail: {
		forContactInfoEdit: { invalidate: vi.fn(), setData: vi.fn() },
		forContactInfo: { invalidate: vi.fn() },
		forEditDrawer: { invalidate: vi.fn(), setData: vi.fn() },
		getLinkOptions: { invalidate: vi.fn() },
	},
}

/** Existing, valid email used across the "editing" tests. */
const existingEmail = {
	id: 'orgEmail_test',
	email: 'test@example.org',
	firstName: 'Jane',
	lastName: 'Doe',
	primary: false,
	published: true,
	deleted: false,
	titleId: null,
	locationOnly: false,
	serviceOnly: false,
	description: '',
	descriptionId: null,
}

const setup = ({
	createNew,
	id = 'orgEmail_test',
	initialData = existingEmail,
	orgLocationId,
}: {
	createNew?: true
	id?: string
	initialData?: typeof existingEmail | null
	orgLocationId?: string
} = {}) => {
	routerState.query = orgLocationId ? { orgLocationId } : {}

	utilsStub.orgEmail.forContactInfoEdit.invalidate.mockClear()
	utilsStub.orgEmail.forContactInfoEdit.setData.mockClear()
	utilsStub.orgEmail.forContactInfo.invalidate.mockClear()
	utilsStub.orgEmail.forEditDrawer.invalidate.mockClear()
	utilsStub.orgEmail.forEditDrawer.setData.mockClear()
	utilsStub.orgEmail.getLinkOptions.invalidate.mockClear()

	forEditDrawerMock.mockReturnValue({ data: initialData, isFetching: false } as never)
	useUtilsMock.mockReturnValue(utilsStub as unknown as never)

	const updateMutate = vi.fn()
	updateMutationMock.mockReturnValue({ mutate: updateMutate, isPending: false } as never)

	const locationLinkMutate = vi.fn()
	locationLinkMutationMock.mockReturnValue({ mutate: locationLinkMutate, isPending: false } as never)

	const view = createNew
		? render(<EmailDrawer createNew>Add New Email</EmailDrawer>)
		: render(<EmailDrawer id={id}>Edit Email</EmailDrawer>)

	return { ...view, updateMutate, locationLinkMutate }
}

const openDrawer = async () => {
	await userEvent.click(screen.getByRole('button', { name: /Add New Email|Edit Email/ }))
	await waitFor(() => expect(screen.getByRole('heading', { name: /Add New|Edit/ })).toBeInTheDocument())
}

describe('EmailDrawer - opening and loading', () => {
	it('does not fire the detail query while the drawer is closed', () => {
		setup()
		expect(forEditDrawerMock.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false })
	})

	it('shows the existing email once opened', async () => {
		setup()
		await openDrawer()
		expect(screen.getByDisplayValue('test@example.org')).toBeInTheDocument()
	})
})

describe('EmailDrawer - editing and saving', () => {
	it('saves the edited email address', async () => {
		const { updateMutate } = setup()
		await openDrawer()

		fireEvent.change(screen.getByLabelText('Email', { exact: false }), {
			target: { value: 'changed@example.org' },
		})
		await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

		await waitFor(() => expect(updateMutate).toHaveBeenCalledTimes(1))
		const [payload] = updateMutate.mock.calls[0] as [{ email: string }]
		expect(payload.email).toBe('changed@example.org')
	})

	it('toggles the deleted flag', async () => {
		const { updateMutate } = setup()
		await openDrawer()

		await userEvent.click(screen.getByRole('checkbox', { name: 'Deleted' }))
		await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

		await waitFor(() => expect(updateMutate).toHaveBeenCalledTimes(1))
		const [payload] = updateMutate.mock.calls[0] as [{ deleted: boolean }]
		expect(payload.deleted).toBe(true)
	})

	it('Save is disabled until the form becomes dirty', async () => {
		setup()
		await openDrawer()
		expect(screen.getByRole('button', { name: /^Save$/ })).toBeDisabled()

		fireEvent.change(screen.getByLabelText('Email', { exact: false }), {
			target: { value: 'changed@example.org' },
		})
		expect(screen.getByRole('button', { name: /^Save$/ })).not.toBeDisabled()
	})
})

describeCloseAndUnsavedChangesBehavior({
	drawerName: 'EmailDrawer',
	openDrawer,
	setup,
	fieldLabel: 'Email',
	changedValue: 'changed@example.org',
	mutateKey: 'updateMutate',
})

describe('EmailDrawer - creating a new email', () => {
	it('creates a new email with the typed fields', async () => {
		const { updateMutate } = setup({ createNew: true, initialData: null })
		await openDrawer()

		fireEvent.change(screen.getByLabelText('Email', { exact: false }), {
			target: { value: 'new@example.org' },
		})
		await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

		await waitFor(() => expect(updateMutate).toHaveBeenCalledTimes(1))
		const [payload] = updateMutate.mock.calls[0] as [{ email: string }]
		expect(payload.email).toBe('new@example.org')
	})

	it('links a newly created email to the current location', async () => {
		const { updateMutate } = setup({ createNew: true, initialData: null, orgLocationId: 'oloc_test' })
		await openDrawer()

		fireEvent.change(screen.getByLabelText('Email', { exact: false }), {
			target: { value: 'new@example.org' },
		})
		await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

		await waitFor(() => expect(updateMutate).toHaveBeenCalledTimes(1))
		const [payload] = updateMutate.mock.calls[0] as [{ linkLocationId: string }]
		expect(payload.linkLocationId).toBe('oloc_test')
	})
})

describe('EmailDrawer - unlink from location', () => {
	it('shows the unlink button when editing from a location context', async () => {
		setup({ orgLocationId: 'orgLocation_test' })
		await openDrawer()
		expect(screen.getByRole('button', { name: /unlink from this location/i })).toBeInTheDocument()
	})

	it('does not show the unlink button with no location context', async () => {
		setup()
		await openDrawer()
		expect(screen.queryByRole('button', { name: /unlink from this location/i })).not.toBeInTheDocument()
	})

	it('clicking unlink calls locationLink with the correct ids', async () => {
		const { locationLinkMutate } = setup({ orgLocationId: 'orgLocation_test' })
		await openDrawer()

		await userEvent.click(screen.getByRole('button', { name: /unlink from this location/i }))

		expect(locationLinkMutate).toHaveBeenCalledWith({
			orgEmailId: 'orgEmail_test',
			orgLocationId: 'orgLocation_test',
			action: 'unlink',
		})
	})
})

describeSharedItemSaveWarningBehavior({
	drawerName: 'EmailDrawer',
	openDrawer,
	setup,
	fieldLabel: 'Email',
	changedValue: 'changed@example.org',
	mutateKey: 'updateMutate',
	entityLabel: 'email',
	linkedInitialData: {
		...existingEmail,
		locations: [{ orgLocationId: 'oloc_test', location: { name: 'Downtown Office' } }],
	},
})
