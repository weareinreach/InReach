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
	useOrgInfo: () => ({ id: 'orgn_test', slug: 'mock-org-slug' }),
}))

const serviceTypesFixture = [{ id: 'smsv_test', name: 'Twitter', logoIcon: 'twitter' }]

vi.mock('~ui/lib/trpcClient', () => ({
	trpc: {
		orgSocialMedia: {
			forEditDrawer: { useQuery: vi.fn() },
			upsert: { useMutation: vi.fn() },
			locationLink: { useMutation: vi.fn() },
			getServiceTypes: { useQuery: vi.fn() },
		},
		useUtils: vi.fn(),
	},
}))

const { trpc } = await import('~ui/lib/trpcClient')
const { SocialMediaDrawer } = await import('./index')

const forEditDrawerMock = vi.mocked(trpc.orgSocialMedia.forEditDrawer.useQuery)
const upsertMutationMock = vi.mocked(trpc.orgSocialMedia.upsert.useMutation)
const locationLinkMutationMock = vi.mocked(trpc.orgSocialMedia.locationLink.useMutation)
const getServiceTypesMock = vi.mocked(trpc.orgSocialMedia.getServiceTypes.useQuery)
const useUtilsMock = vi.mocked(trpc.useUtils)

const utilsStub = {
	orgSocialMedia: {
		forContactInfoEdits: { invalidate: vi.fn(), setData: vi.fn() },
		forContactInfo: { invalidate: vi.fn() },
		forEditDrawer: { invalidate: vi.fn(), setData: vi.fn() },
		getLinkOptions: { invalidate: vi.fn() },
	},
}

/** Existing, valid social media entry used across the "editing" tests. */
const existingSocialMedia = {
	id: 'osmd_test',
	username: 'someuser',
	url: 'https://twitter.com/someuser',
	published: true,
	deleted: false,
	serviceId: 'smsv_test',
	organizationId: 'orgn_test',
	orgLocationOnly: false,
	service: { id: 'smsv_test', name: 'Twitter', logoIcon: 'twitter' },
}

const applyCommonMocks = () => {
	getServiceTypesMock.mockImplementation(((
		_input: unknown,
		opts?: { select?: (d: typeof serviceTypesFixture) => unknown }
	) => ({
		data: opts?.select ? opts.select(serviceTypesFixture) : serviceTypesFixture,
	})) as never)
	useUtilsMock.mockReturnValue(utilsStub as unknown as never)
}

const setup = ({
	createNew,
	id = 'osmd_test',
	initialData = existingSocialMedia,
	orgLocationId,
}: {
	createNew?: true
	id?: string
	initialData?: typeof existingSocialMedia | null
	orgLocationId?: string
} = {}) => {
	routerState.query = orgLocationId ? { orgLocationId } : {}

	utilsStub.orgSocialMedia.forContactInfoEdits.invalidate.mockClear()
	utilsStub.orgSocialMedia.forContactInfoEdits.setData.mockClear()
	utilsStub.orgSocialMedia.forContactInfo.invalidate.mockClear()
	utilsStub.orgSocialMedia.forEditDrawer.invalidate.mockClear()
	utilsStub.orgSocialMedia.forEditDrawer.setData.mockClear()
	utilsStub.orgSocialMedia.getLinkOptions.invalidate.mockClear()

	forEditDrawerMock.mockReturnValue({ data: initialData, isFetching: false } as never)
	applyCommonMocks()

	const upsertMutate = vi.fn()
	upsertMutationMock.mockReturnValue({ mutate: upsertMutate, isPending: false } as never)

	const locationLinkMutate = vi.fn()
	locationLinkMutationMock.mockReturnValue({ mutate: locationLinkMutate, isPending: false } as never)

	const view = createNew
		? render(<SocialMediaDrawer createNew>Add New Social Media</SocialMediaDrawer>)
		: render(<SocialMediaDrawer id={id}>Edit Social Media</SocialMediaDrawer>)

	return { ...view, upsertMutate, locationLinkMutate }
}

const openDrawer = async () => {
	await userEvent.click(screen.getByRole('button', { name: /Add New Social Media|Edit Social Media/ }))
	await waitFor(() => expect(screen.getByRole('heading', { name: /Add New|Edit/ })).toBeInTheDocument())
}

describe('SocialMediaDrawer - opening and loading', () => {
	it('does not fire the detail query while the drawer is closed', () => {
		setup()
		expect(forEditDrawerMock.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false })
	})

	it('shows the existing entry once opened', async () => {
		setup()
		await openDrawer()
		expect(screen.getByDisplayValue('someuser')).toBeInTheDocument()
	})
})

describe('SocialMediaDrawer - editing and saving', () => {
	it('saves the edited username', async () => {
		const { upsertMutate } = setup()
		await openDrawer()

		fireEvent.change(screen.getByLabelText('Username/handle', { exact: false }), {
			target: { value: 'changeduser' },
		})
		await userEvent.click(screen.getByRole('button', { name: /^Save$/ }))

		await waitFor(() => expect(upsertMutate).toHaveBeenCalledTimes(1))
		const [payload] = upsertMutate.mock.calls[0] as [{ username: string; operation: string }]
		expect(payload.username).toBe('changeduser')
		expect(payload.operation).toBe('update')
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

		fireEvent.change(screen.getByLabelText('Username/handle', { exact: false }), {
			target: { value: 'changeduser' },
		})
		expect(screen.getByRole('button', { name: /^Save$/ })).not.toBeDisabled()
	})
})

describeCloseAndUnsavedChangesBehavior({
	drawerName: 'SocialMediaDrawer',
	openDrawer,
	setup,
	fieldLabel: 'Username/handle',
	changedValue: 'changeduser',
	mutateKey: 'upsertMutate',
})

describe('SocialMediaDrawer - unlink from location', () => {
	it('shows the unlink button when editing from a location context', async () => {
		setup({ orgLocationId: 'oloc_test' })
		await openDrawer()
		expect(screen.getByRole('button', { name: /unlink from this location/i })).toBeInTheDocument()
	})

	it('does not show the unlink button with no location context', async () => {
		setup()
		await openDrawer()
		expect(screen.queryByRole('button', { name: /unlink from this location/i })).not.toBeInTheDocument()
	})

	it('clicking unlink calls locationLink with the correct ids', async () => {
		const { locationLinkMutate } = setup({ orgLocationId: 'oloc_test' })
		await openDrawer()

		await userEvent.click(screen.getByRole('button', { name: /unlink from this location/i }))

		expect(locationLinkMutate).toHaveBeenCalledWith({
			orgSocialMediaId: 'osmd_test',
			orgLocationId: 'oloc_test',
			action: 'unlink',
		})
	})
})

describeSharedItemSaveWarningBehavior({
	drawerName: 'SocialMediaDrawer',
	openDrawer,
	setup,
	fieldLabel: 'Username/handle',
	changedValue: 'changeduser',
	mutateKey: 'upsertMutate',
	entityLabel: 'entry',
	linkedInitialData: {
		...existingSocialMedia,
		locations: [{ orgLocationId: 'oloc_test', location: { name: 'Downtown Office' } }],
	},
})
