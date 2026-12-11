import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { render, screen } from '~ui/test/test-utils'

import { UserReviewSubmit } from './UserReviewSubmit'

vi.mock('next/router', () => ({
	useRouter: () => ({
		pathname: '',
		query: { slug: 'test-org' },
		push: vi.fn(),
	}),
}))

// UserAvatar (rendered above the review Textarea) calls next-auth's useSession(), which throws
// without a mounted <SessionProvider> (nothing in this render tree provides one).
vi.mock('next-auth/react', () => ({
	useSession: vi.fn(() => ({ data: null, status: 'unauthenticated' })),
}))

vi.mock('~ui/lib/trpcClient', () => ({
	trpc: {
		organization: {
			getIdFromSlug: { useQuery: vi.fn() },
		},
		review: {
			create: { useMutation: vi.fn() },
		},
		useUtils: vi.fn(),
	},
}))

const { trpc } = await import('~ui/lib/trpcClient')
const useIdFromSlugMock = vi.mocked(trpc.organization.getIdFromSlug.useQuery)
const useCreateReviewMock = vi.mocked(trpc.review.create.useMutation)
const useUtilsMock = vi.mocked(trpc.useUtils)

const makeUtilsStub = () => ({
	organization: { forOrgPage: { invalidate: vi.fn() } },
	location: { forLocationPage: { invalidate: vi.fn() } },
})

describe('UserReviewSubmit', () => {
	it('sets spellCheck on the review text field', () => {
		useIdFromSlugMock.mockReturnValue({ data: { id: 'org_1' }, status: 'success' } as never)
		useCreateReviewMock.mockReturnValue({ mutate: vi.fn(), isPending: false } as never)
		useUtilsMock.mockReturnValue(makeUtilsStub() as never)

		render(<UserReviewSubmit />)

		expect(screen.getByLabelText('Review this resource')).toHaveAttribute('spellcheck', 'true')
	})

	it('submits the rating, review text, and resolved organizationId together', async () => {
		useIdFromSlugMock.mockReturnValue({ data: { id: 'org_1' }, status: 'success' } as never)
		const submitMutate = vi.fn()
		useCreateReviewMock.mockReturnValue({ mutate: submitMutate, isPending: false } as never)
		useUtilsMock.mockReturnValue(makeUtilsStub() as never)

		render(<UserReviewSubmit />)
		const user = userEvent.setup()

		await user.type(screen.getByLabelText('Review this resource'), 'Great help, would recommend')
		// Mantine's Rating commits the value via the <label> wrapping each star's radio input, not the
		// input's own onChange - clicking the input directly never updates the value.
		const stars = screen.getAllByRole('radio')
		const lastStar = stars[stars.length - 1]!
		const lastStarLabel = document.querySelector(`label[for="${lastStar.id}"]`)
		await user.click(lastStarLabel!)
		await user.click(screen.getByRole('button', { name: /submit review/i }))

		expect(submitMutate).toHaveBeenCalledWith(
			expect.objectContaining({
				organizationId: 'org_1',
				reviewText: 'Great help, would recommend',
				rating: 5,
			})
		)
	})

	it('on success, invalidates the org/location pages and closes the modal', async () => {
		useIdFromSlugMock.mockReturnValue({ data: { id: 'org_1' }, status: 'success' } as never)
		const utilsStub = makeUtilsStub()
		let onSuccess: (() => void) | undefined
		useCreateReviewMock.mockImplementation(((opts: { onSuccess?: () => void }) => {
			onSuccess = opts.onSuccess
			return { mutate: vi.fn(), isPending: false }
		}) as never)
		useUtilsMock.mockReturnValue(utilsStub as never)
		const closeModalHandler = vi.fn()

		render(<UserReviewSubmit closeModalHandler={closeModalHandler} />)
		onSuccess?.()

		expect(utilsStub.organization.forOrgPage.invalidate).toHaveBeenCalled()
		expect(utilsStub.location.forLocationPage.invalidate).toHaveBeenCalled()
		expect(closeModalHandler).toHaveBeenCalled()
	})

	/**
	 * Previously had zero error handling at all - a failed review submission showed the user nothing, with no
	 * indication the submit didn't actually work.
	 */
	it('on a failed submit, shows a visible error instead of failing silently', async () => {
		useIdFromSlugMock.mockReturnValue({ data: { id: 'org_1' }, status: 'success' } as never)
		let onError: ((error: { message: string }) => void) | undefined
		useCreateReviewMock.mockImplementation(((opts: { onError?: (error: { message: string }) => void }) => {
			onError = opts.onError
			return { mutate: vi.fn(), isPending: false }
		}) as never)
		useUtilsMock.mockReturnValue(makeUtilsStub() as never)

		render(<UserReviewSubmit />)
		onError?.({ message: 'Something broke' })

		expect(await screen.findByText('Something broke')).toBeInTheDocument()
	})
})
