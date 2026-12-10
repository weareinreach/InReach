import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { fireEvent, render, screen, waitFor, within } from '~ui/test/test-utils'

const routerState: { query: Record<string, string> } = { query: {} }

vi.mock('next/router', () => ({
	useRouter: () => ({ query: routerState.query, pathname: '', push: vi.fn() }),
}))

vi.mock('~ui/hooks/useOrgInfo', () => ({
	useOrgInfo: () => ({ id: 'orgn_test', slug: 'mock-org-slug' }),
}))

vi.mock('~ui/lib/trpcClient', () => ({
	trpc: {
		orgWebsite: {
			forEditDrawer: { useQuery: vi.fn() },
			upsert: { useMutation: vi.fn() },
			locationLink: { useMutation: vi.fn() },
		},
		useUtils: vi.fn(),
	},
}))

const { trpc } = await import('~ui/lib/trpcClient')
const { WebsiteDrawer } = await import('./index')

const forEditDrawerMock = vi.mocked(trpc.orgWebsite.forEditDrawer.useQuery)
const upsertMutationMock = vi.mocked(trpc.orgWebsite.upsert.useMutation)
const locationLinkMutationMock = vi.mocked(trpc.orgWebsite.locationLink.useMutation)
const useUtilsMock = vi.mocked(trpc.useUtils)

const utilsStub = {
	orgWebsite: {
		forContactInfoEdit: { invalidate: vi.fn(), setData: vi.fn() },
		forContactInfo: { invalidate: vi.fn() },
		forEditDrawer: { invalidate: vi.fn(), setData: vi.fn() },
		getLinkOptions: { invalidate: vi.fn() },
	},
} as unknown as never

/** Existing, valid website used across the "editing" tests. */
const existingWebsite = {
	id: 'oweb_test',
	url: 'https://example.org',
	isPrimary: false,
	published: true,
	deleted: false,
	organizationId: 'orgn_test',
	orgLocationOnly: false,
	description: undefined,
}

const setup = ({
	createNew,
	id = 'oweb_test',
	initialData = existingWebsite,
	orgLocationId,
}: {
	createNew?: true
	id?: string
	initialData?: typeof existingWebsite | null
	orgLocationId?: string
} = {}) => {
	routerState.query = orgLocationId ? { orgLocationId } : {}

	utilsStub.orgWebsite.forContactInfoEdit.invalidate.mockClear()
	utilsStub.orgWebsite.forContactInfoEdit.setData.mockClear()
	utilsStub.orgWebsite.forContactInfo.invalidate.mockClear()
	utilsStub.orgWebsite.forEditDrawer.invalidate.mockClear()
	utilsStub.orgWebsite.forEditDrawer.setData.mockClear()
	utilsStub.orgWebsite.getLinkOptions.invalidate.mockClear()

	forEditDrawerMock.mockReturnValue({ data: initialData, isFetching: false } as never)
	useUtilsMock.mockReturnValue(utilsStub)

	const upsertMutate = vi.fn()
	upsertMutationMock.mockReturnValue({ mutate: upsertMutate, isPending: false } as never)

	const locationLinkMutate = vi.fn()
	locationLinkMutationMock.mockReturnValue({ mutate: locationLinkMutate, isPending: false } as never)

	const view = createNew
		? render(<WebsiteDrawer createNew>Add New Website</WebsiteDrawer>)
		: render(<WebsiteDrawer id={id}>Edit Website</WebsiteDrawer>)

	return { ...view, upsertMutate, locationLinkMutate }
}

const openDrawer = async () => {
	await userEvent.click(screen.getByRole('button', { name: /Add New Website|Edit Website/ }))
	await waitFor(() => expect(screen.getByRole('heading', { name: /Add New|Edit/ })).toBeInTheDocument())
}

describe('WebsiteDrawer - opening and loading', () => {
	it('does not fire the detail query while the drawer is closed', () => {
		setup()
		expect(forEditDrawerMock.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false })
	})

	it('shows the existing website once opened', async () => {
		setup()
		await openDrawer()
		expect(screen.getByDisplayValue('https://example.org')).toBeInTheDocument()
	})
})

describe('WebsiteDrawer - editing and saving', () => {
	it('saves the edited url', async () => {
		const { upsertMutate } = setup()
		await openDrawer()

		fireEvent.change(screen.getByLabelText('Website URL', { exact: false }), {
			target: { value: 'https://changed.example.org' },
		})
		await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

		await waitFor(() => expect(upsertMutate).toHaveBeenCalledTimes(1))
		const [payload] = upsertMutate.mock.calls[0] as [{ url: string }]
		expect(payload.url).toBe('https://changed.example.org')
	})

	it('toggles the deleted flag', async () => {
		const { upsertMutate } = setup()
		await openDrawer()

		await userEvent.click(screen.getByRole('checkbox', { name: 'Deleted' }))
		await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

		await waitFor(() => expect(upsertMutate).toHaveBeenCalledTimes(1))
		const [payload] = upsertMutate.mock.calls[0] as [{ deleted: boolean }]
		expect(payload.deleted).toBe(true)
	})

	it('Save is disabled until the form becomes dirty', async () => {
		setup()
		await openDrawer()
		expect(screen.getByRole('button', { name: /^Save$/ })).toBeDisabled()

		fireEvent.change(screen.getByLabelText('Website URL', { exact: false }), {
			target: { value: 'https://changed.example.org' },
		})
		expect(screen.getByRole('button', { name: /^Save$/ })).not.toBeDisabled()
	})
})

describe('WebsiteDrawer - close / unsaved changes', () => {
	it('closes immediately when there are no unsaved changes', async () => {
		setup()
		await openDrawer()
		await userEvent.click(screen.getByRole('button', { name: 'Close' }))
		await waitFor(() => expect(screen.queryByRole('heading', { name: /Edit/ })).not.toBeInTheDocument())
	})

	it('shows an unsaved-changes prompt when closing a dirty form', async () => {
		setup()
		await openDrawer()
		fireEvent.change(screen.getByLabelText('Website URL', { exact: false }), {
			target: { value: 'https://changed.example.org' },
		})

		await userEvent.click(screen.getByRole('button', { name: 'Close' }))

		expect(await screen.findByText('You have unsaved changes')).toBeInTheDocument()
	})

	it('Discard closes without saving', async () => {
		const { upsertMutate } = setup()
		await openDrawer()
		fireEvent.change(screen.getByLabelText('Website URL', { exact: false }), {
			target: { value: 'https://changed.example.org' },
		})
		await userEvent.click(screen.getByRole('button', { name: 'Close' }))
		await screen.findByText('You have unsaved changes')

		await userEvent.click(screen.getByRole('button', { name: 'Discard' }))

		expect(upsertMutate).not.toHaveBeenCalled()
		await waitFor(() => expect(screen.queryByRole('heading', { name: /Edit/ })).not.toBeInTheDocument())
	})
})

describe('WebsiteDrawer - creating a new website', () => {
	it('creates a new website with the typed url', async () => {
		const { upsertMutate } = setup({ createNew: true, initialData: null })
		await openDrawer()

		fireEvent.change(screen.getByLabelText('Website URL', { exact: false }), {
			target: { value: 'https://new.example.org' },
		})
		await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

		await waitFor(() => expect(upsertMutate).toHaveBeenCalledTimes(1))
		const [payload] = upsertMutate.mock.calls[0] as [{ url: string; operation: string }]
		expect(payload.url).toBe('https://new.example.org')
		expect(payload.operation).toBe('create')
	})

	it('marks a website created from a location context as location-only', async () => {
		const { upsertMutate } = setup({ createNew: true, initialData: null, orgLocationId: 'oloc_test' })
		await openDrawer()

		fireEvent.change(screen.getByLabelText('Website URL', { exact: false }), {
			target: { value: 'https://new.example.org' },
		})
		await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

		await waitFor(() => expect(upsertMutate).toHaveBeenCalledTimes(1))
		const [payload] = upsertMutate.mock.calls[0] as [{ orgLocationOnly: boolean; orgLocationId: string }]
		expect(payload.orgLocationOnly).toBe(true)
		expect(payload.orgLocationId).toBe('oloc_test')
	})
})

describe('WebsiteDrawer - unlink from location', () => {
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
			orgWebsiteId: 'oweb_test',
			orgLocationId: 'orgLocation_test',
			action: 'unlink',
		})
	})
})

describe('WebsiteDrawer - shared item save warning', () => {
	const linkedWebsite = {
		...existingWebsite,
		locations: [{ orgLocationId: 'oloc_test', location: { name: 'Downtown Office' } }],
	}

	it('warns before saving a website that is linked to a location', async () => {
		const { upsertMutate } = setup({ initialData: linkedWebsite as never })
		await openDrawer()
		fireEvent.change(screen.getByLabelText('Website URL', { exact: false }), {
			target: { value: 'https://changed.example.org' },
		})

		await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

		expect(await screen.findByText(/Downtown Office/)).toBeInTheDocument()
		expect(upsertMutate).not.toHaveBeenCalled()
	})

	it('saves once the warning is confirmed', async () => {
		const { upsertMutate } = setup({ initialData: linkedWebsite as never })
		await openDrawer()
		fireEvent.change(screen.getByLabelText('Website URL', { exact: false }), {
			target: { value: 'https://changed.example.org' },
		})

		await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))
		const dialog = await screen.findByRole('dialog', { name: /shared contact info/i })
		await userEvent.click(within(dialog).getByRole('button', { name: /^Save$/ }))

		await waitFor(() => expect(upsertMutate).toHaveBeenCalledTimes(1))
	})

	it('does not warn when the website is not linked to any location', async () => {
		const { upsertMutate } = setup()
		await openDrawer()
		fireEvent.change(screen.getByLabelText('Website URL', { exact: false }), {
			target: { value: 'https://changed.example.org' },
		})

		await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

		await waitFor(() => expect(upsertMutate).toHaveBeenCalledTimes(1))
		expect(screen.queryByText(/shared contact info/i)).not.toBeInTheDocument()
	})
})
