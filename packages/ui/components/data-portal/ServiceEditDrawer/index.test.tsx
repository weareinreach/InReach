import { act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { type ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { testI18n } from '~ui/test/i18nTestInstance'
import { expectNoLeakedIdentifiers, render, screen, waitFor } from '~ui/test/test-utils'

/**
 * Covers the create-mode "processing gate" this drawer added after a real, live-confirmed incident
 * (2026-12-13): a brand-new service's real data (Published/Deleted, hours, attributes, coverage area) doesn't
 * arrive in the save's own response - it lands later via a background refetch. Close/Save must stay blocked,
 * and the "Saved" toast deferred, until that refetch actually resolves - and reopening afterward must
 * continue editing the same real service, never a blank form (nothing regenerates its id).
 *
 * The equivalent Playwright E2E test (apps/app/tests/crud/data-portal-service-edit.spec.ts) exercises this
 * against a real Crowdin-backed save, which is correct for proving the real thing works end-to-end but
 * couples the test's reliability to Crowdin's real, variable network latency (confirmed: failing runs ran
 * right up to the test timeout, passing runs finished in a third of the time) - it is not what this gating
 * logic itself actually depends on. This test verifies the same logic deterministically, by controlling
 * exactly when the drawer's own query "arrives" with real data, with no network involved at all.
 */

// jsdom has no FontFaceSet API - Mantine's autosize Textarea (used for this drawer's Description field,
// the only drawer in this codebase using `autosize`) listens for `document.fonts`'s "loadingdone" event
// unconditionally, crashing the whole render in an effect otherwise. Scoped to this file rather than the
// shared test setup, since no other existing test needs it.
if (!document.fonts) {
	Object.defineProperty(document, 'fonts', {
		writable: true,
		value: { addEventListener: () => {}, removeEventListener: () => {} },
	})
}

const routerState: { query: Record<string, string> } = { query: {} }

vi.mock('next/router', () => ({
	useRouter: () => ({ query: routerState.query, pathname: '', push: vi.fn() }),
}))

vi.mock('~ui/hooks/useOrgInfo', () => ({
	useOrgInfo: () => ({ id: 'organization_test', slug: 'mock-org-slug' }),
}))

// Children only ever reachable once a real (non-placeholder) record exists - irrelevant to the gating
// logic under test here, and each has its own, unrelated tRPC surface not worth mocking out just to let
// this drawer render past the create-mode placeholder.
vi.mock('~ui/components/data-display/ContactInfo', () => ({
	ContactInfo: () => null,
	hasContactInfo: () => false,
}))
vi.mock('~ui/components/data-display/Hours', () => ({ Hours: () => null }))
vi.mock('~ui/components/data-portal/ServiceSelect', () => ({
	ServiceSelect: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock('~ui/modals/CoverageArea', () => ({ CoverageArea: () => null }))
// Rendered as a real button (not `() => null`, unlike the mocks above): these two are the trigger
// ServiceEditDrawer itself renders and disables directly - the thing the "keeps Add Attribute disabled
// until..." test below actually needs to observe. Everything *inside* either modal (the attribute
// picker, the duplicate confirmation) stays irrelevant and unmocked-for beyond this trigger.
vi.mock('~ui/modals/dataPortal/Attributes', () => ({
	AttributeModal: ({ children, disabled }: { children?: React.ReactNode; disabled?: boolean }) => (
		<button disabled={disabled}>{children}</button>
	),
}))
vi.mock('~ui/modals/dataPortal/DuplicateService', () => ({
	DuplicateServiceModal: ({ children, disabled }: { children?: React.ReactNode; disabled?: boolean }) => (
		<button disabled={disabled}>{children}</button>
	),
}))
vi.mock('~ui/modals/Service/ModalText', () => ({ ModalText: () => null }))
vi.mock('./AttributeEditWrapper', () => ({ AttributeEditWrapper: () => null }))

vi.mock('~ui/lib/trpcClient', () => ({
	trpc: {
		service: {
			forServiceEditDrawer: { useQuery: vi.fn() },
			getOptions: { useQuery: vi.fn() },
			upsert: { useMutation: vi.fn() },
			invalidate: vi.fn(),
			forServiceEditDrawer_invalidate: vi.fn(),
		},
		fieldOpt: {
			countryGovDistMap: { useQuery: vi.fn() },
			ccaMap: { useQuery: vi.fn() },
			attributesByCategory: { useQuery: vi.fn() },
		},
		organization: {
			attachAttribute: { useMutation: vi.fn() },
		},
		serviceArea: {
			delFromArea: { useMutation: vi.fn() },
		},
		useUtils: vi.fn(),
	},
}))

const { trpc } = await import('~ui/lib/trpcClient')
const { ServiceEditDrawer } = await import('./index')

const forServiceEditDrawerMock = vi.mocked(trpc.service.forServiceEditDrawer.useQuery)
const getOptionsMock = vi.mocked(trpc.service.getOptions.useQuery)
const upsertMutationMock = vi.mocked(trpc.service.upsert.useMutation)
const countryGovDistMapMock = vi.mocked(trpc.fieldOpt.countryGovDistMap.useQuery)
const ccaMapMock = vi.mocked(trpc.fieldOpt.ccaMap.useQuery)
const attributesByCategoryMock = vi.mocked(trpc.fieldOpt.attributesByCategory.useQuery)
const attachAttributeMutationMock = vi.mocked(trpc.organization.attachAttribute.useMutation)
const delFromAreaMutationMock = vi.mocked(trpc.serviceArea.delFromArea.useMutation)
const useUtilsMock = vi.mocked(trpc.useUtils)

const placeholderData = {
	accessDetails: [],
	attributes: [],
	deleted: false,
	emails: [],
	hours: {},
	locations: [],
	phones: [],
	published: false,
	serviceAreas: null,
	services: [],
	description: { text: '', key: '', ns: '', crowdinId: null },
	name: { text: '', key: '', ns: '', crowdinId: null },
}

const realServiceData = {
	...placeholderData,
	published: true,
	name: { text: 'Real Saved Service', key: 'k', ns: 'org-data', crowdinId: null },
}

/**
 * Mutable so the test can flip what the drawer's own query returns mid-test, simulating the real background
 * refetch resolving - without any network/timer involved.
 */
let queryState: { data: typeof placeholderData; isPlaceholderData: boolean; error: undefined }

const utilsStub = {
	location: { invalidate: vi.fn() },
	service: {
		invalidate: vi.fn(),
		forServiceEditDrawer: { invalidate: vi.fn() },
		forServiceModal: { invalidate: vi.fn() },
	},
}

const setup = () => {
	routerState.query = {}
	queryState = { data: placeholderData, isPlaceholderData: true, error: undefined }

	forServiceEditDrawerMock.mockImplementation(() => queryState as never)
	getOptionsMock.mockReturnValue({ data: [] } as never)
	countryGovDistMapMock.mockReturnValue({ data: new Map() } as never)
	ccaMapMock.mockReturnValue({ data: { byId: new Map() } } as never)
	attributesByCategoryMock.mockReturnValue({ data: [] } as never)
	useUtilsMock.mockReturnValue(utilsStub as unknown as never)

	const upsertMutate = vi.fn()
	upsertMutationMock.mockReturnValue({ mutate: upsertMutate, isPending: false } as never)

	const attachAttributeMutate = vi.fn()
	attachAttributeMutationMock.mockReturnValue({ mutate: attachAttributeMutate, isPending: false } as never)

	const view = render(<ServiceEditDrawer createNew>Add new service</ServiceEditDrawer>)

	return { ...view, upsertMutate }
}

/**
 * Forces React to reconcile and re-invoke every hook (including the mocked ones) against the latest
 * `queryState` - `act()` alone does nothing here, since mutating a variable a mock reads from isn't itself a
 * state/prop change React would notice on its own.
 */
const forceRerender = (rerender: (ui: ReactElement) => void) => {
	act(() => {
		rerender(<ServiceEditDrawer createNew>Add new service</ServiceEditDrawer>)
	})
}

const openDrawer = async () => {
	await userEvent.click(screen.getByRole('button', { name: 'Add new service' }))
	await waitFor(() => expect(screen.getByRole('textbox', { name: 'Service Name' })).toBeInTheDocument())
}

/**
 * Simulates the real save succeeding (the server write itself - always fast) without yet resolving the
 * drawer's own background data refetch (the slow, Crowdin-dependent part this test deliberately doesn't
 * model, since the gating logic doesn't care how slow that part is, only whether it has happened yet).
 */
const simulateSaveSucceeded = (upsertMutate: ReturnType<typeof vi.fn>) => {
	const options = upsertMutationMock.mock.calls.at(-1)?.[0] as { onSuccess?: () => void }
	act(() => {
		options.onSuccess?.()
	})
	return upsertMutate.mock.calls.at(-1)?.[0] as { id: string }
}

/**
 * Simulates the background refetch actually landing with the service's real data. Mutating `queryState` alone
 * changes nothing visible - the mocked hook is only ever re-invoked when this component actually re-renders,
 * so that has to be forced explicitly (`rerender` with the same element, which still reads the now-updated
 * `queryState` on its next call).
 */
const simulateRealDataArrived = (rerender: (ui: ReactElement) => void) => {
	queryState = { data: realServiceData, isPlaceholderData: false, error: undefined }
	forceRerender(rerender)
}

describe('ServiceEditDrawer - create-mode processing gate', () => {
	/**
	 * Real production bug (reported on a Vercel preview build, 2026-12-16): attaching an attribute to a
	 * brand-new, not-yet-saved service threw "Error Saving Attribute" - confirmed via direct DB query that the
	 * service row didn't exist yet when the request was made. Root cause: this button's disabled condition used
	 * to be `hasFormChanges || (!data && isNew)`, but `data` is never falsy here - `forServiceEditDrawer`'s
	 * query has static `placeholderData`, which TanStack Query returns even while the query is disabled (true
	 * for a new service before its first save). `!data` was dead code; the `isNew` guard it was meant to gate
	 * never actually fired. Fixed to just `isNew` - no test had ever opened this drawer in create mode and
	 * checked this button's disabled state before.
	 */
	it('keeps Add Attribute disabled until the service is actually saved and its real data has arrived', async () => {
		const { rerender } = setup()
		await openDrawer()

		expect(screen.getByRole('button', { name: 'Add Attribute' })).toBeDisabled()

		simulateRealDataArrived(rerender)

		await waitFor(() => expect(screen.getByRole('button', { name: 'Add Attribute' })).toBeEnabled())
	})

	it('blocks Close immediately after a successful save, while the real data is still pending', async () => {
		const { upsertMutate } = setup()
		await openDrawer()

		await userEvent.type(screen.getByRole('textbox', { name: 'Service Name' }), 'New Service')
		await userEvent.click(screen.getByRole('button', { name: /^save$/i }))
		await waitFor(() => expect(upsertMutate).toHaveBeenCalledTimes(1))
		simulateSaveSucceeded(upsertMutate)

		// Still create-mode placeholder, not the real edit view - the real data hasn't arrived yet.
		expect(screen.getByText("Click 'Save' to create service and to add further details.")).toBeInTheDocument()

		await userEvent.click(screen.getByRole('button', { name: 'Close' }))
		// A no-op: the drawer is still open, the Service Name field is still rendered.
		expect(screen.getByRole('textbox', { name: 'Service Name' })).toBeInTheDocument()
	})

	it('unblocks Close once the real data arrives, and reopening continues editing the same service (not a blank form)', async () => {
		const { upsertMutate, rerender } = setup()
		await openDrawer()

		await userEvent.type(screen.getByRole('textbox', { name: 'Service Name' }), 'New Service')
		await userEvent.click(screen.getByRole('button', { name: /^save$/i }))
		await waitFor(() => expect(upsertMutate).toHaveBeenCalledTimes(1))
		simulateSaveSucceeded(upsertMutate)

		simulateRealDataArrived(rerender)

		// The real edit view is now showing - Published/Deleted only render once `data && !isNew`.
		await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Published' })).toBeInTheDocument())

		await userEvent.click(screen.getByRole('button', { name: 'Close' }))
		await waitFor(() =>
			expect(screen.queryByRole('textbox', { name: 'Service Name' })).not.toBeInTheDocument()
		)

		await openDrawer()
		// Reopening the same still-mounted trigger shows the real, just-saved service's name - not a
		// blank field, and not re-fetched under a different id (the drawer's own query is never given a
		// new id to fetch after a create succeeds).
		expect(screen.getByRole('textbox', { name: 'Service Name' })).toHaveValue('Real Saved Service')
	})
})

describe('ServiceEditDrawer - coverage area rendering', () => {
	// Gap this closes: every other test in this file mocks `CoverageArea` out and renders with
	// `serviceAreas: null` - the actual label-rendering logic below (real `gov-dist` translation lookups,
	// country/district grouping) has never been exercised by any test, unit or e2e, until now. Real
	// production bug this would have caught: `t(govDist.tsKey, { ns: govDist.tsNs })` silently falling
	// back to the raw key ("us-new-york-putnam-county") instead of the translated label ("Putnam") - see
	// apps/app/next-i18next.config.mjs's LocalHTTP backend fix.
	const countryId = 'ctry_test_us'
	const stateId = 'gdst_test_state'
	const countyId = 'gdst_test_county'

	testI18n.addResourceBundle(
		'en',
		'gov-dist',
		{ 'gov-dist-test-state': 'Testland', 'gov-dist-test-county': 'Testville County' },
		true,
		true
	)

	it('renders a district-level service area as "state - district", translated - never the raw tsKey', async () => {
		routerState.query = {}
		getOptionsMock.mockReturnValue({ data: [] } as never)
		attributesByCategoryMock.mockReturnValue({ data: [] } as never)
		useUtilsMock.mockReturnValue(utilsStub as unknown as never)
		upsertMutationMock.mockReturnValue({ mutate: vi.fn(), isPending: false } as never)
		attachAttributeMutationMock.mockReturnValue({ mutate: vi.fn(), isPending: false } as never)
		delFromAreaMutationMock.mockReturnValue({ mutate: vi.fn(), isPending: false } as never)

		const stateEntry = {
			id: stateId,
			tsKey: 'gov-dist-test-state',
			tsNs: 'gov-dist',
			parent: { id: countryId },
		}
		const countyEntry = { id: countyId, tsKey: 'gov-dist-test-county', tsNs: 'gov-dist', parent: stateEntry }
		countryGovDistMapMock.mockReturnValue({
			data: new Map([
				[stateId, stateEntry],
				[countyId, countyEntry],
			]),
		} as never)
		ccaMapMock.mockReturnValue({ data: { byId: new Map([[countryId, 'US']]) } } as never)
		forServiceEditDrawerMock.mockReturnValue({
			data: {
				...realServiceData,
				serviceAreas: { id: 'svar_test', countries: [], districts: [countyId] },
			},
			isPlaceholderData: false,
			error: undefined,
		} as never)

		const { baseElement } = render(
			<ServiceEditDrawer serviceId='osvc_test' autoOpen>
				Edit service
			</ServiceEditDrawer>
		)

		await waitFor(() => expect(screen.getByText('Testland - Testville County')).toBeInTheDocument())
		// Generic check, not specific to gov-dist: none of the raw ids/keys fed into this test's mock
		// data should ever appear as visible text - independent of knowing the correct display string.
		// `baseElement` (not `container`): Mantine's Drawer portals its content to `document.body`,
		// outside the render's own container div.
		expectNoLeakedIdentifiers(baseElement, [stateId, countyId, stateEntry.tsKey, countyEntry.tsKey])
	})
})
