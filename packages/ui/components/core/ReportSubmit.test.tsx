import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { render, screen } from '~ui/test/test-utils'

import { ReportSubmit } from './ReportSubmit'

vi.mock('next-auth/react', () => ({
	useSession: vi.fn(),
}))

vi.mock('~ui/lib/trpcClient', () => ({
	trpc: {
		report: {
			create: { useMutation: vi.fn() },
		},
	},
}))

const { trpc } = await import('~ui/lib/trpcClient')
const { useSession } = await import('next-auth/react')
const useCreateReportMock = vi.mocked(trpc.report.create.useMutation)
const useSessionMock = vi.mocked(useSession)

describe('ReportSubmit', () => {
	it('sets spellCheck on the free-text note field once an issue type reveals it', async () => {
		useSessionMock.mockReturnValue({ data: null, status: 'unauthenticated' } as never)
		useCreateReportMock.mockReturnValue({ mutate: vi.fn(), isPending: false } as never)

		const user = userEvent.setup()
		render(<ReportSubmit itemId='org_1' itemName='Legal Aid Clinic' />)

		await user.click(screen.getByLabelText('Something else'))

		expect(screen.getByLabelText(/add a note/i)).toHaveAttribute('spellcheck', 'true')
	})

	it('submits the org target, issue type, and note together for an org-level report', async () => {
		useSessionMock.mockReturnValue({ data: null, status: 'unauthenticated' } as never)
		const reportMutate = vi.fn()
		useCreateReportMock.mockReturnValue({ mutate: reportMutate, isPending: false } as never)

		const user = userEvent.setup()
		render(<ReportSubmit itemId='org_1' itemName='Legal Aid Clinic' />)

		await user.click(screen.getByLabelText('Something else'))
		await user.type(screen.getByLabelText(/add a note/i), 'The phone number is disconnected')
		await user.click(screen.getByRole('button', { name: /save/i }))

		expect(reportMutate).toHaveBeenCalledWith(
			expect.objectContaining({
				orgId: 'org_1',
				orgName: 'Legal Aid Clinic',
				serviceId: undefined,
				issueType: 'something-else',
				userNote: 'The phone number is disconnected',
				user: null,
			})
		)
	})

	it('submits the service target (not the org) when reporting on a service', async () => {
		useSessionMock.mockReturnValue({ data: null, status: 'unauthenticated' } as never)
		const reportMutate = vi.fn()
		useCreateReportMock.mockReturnValue({ mutate: reportMutate, isPending: false } as never)

		const user = userEvent.setup()
		render(
			<ReportSubmit
				itemId='service_1'
				itemName='Legal Clinic Walk-in'
				orgId='org_1'
				orgName='Legal Aid Clinic'
				serviceId='service_1'
				serviceName='Legal Clinic Walk-in'
			/>
		)

		await user.click(screen.getByLabelText('Service inactive / no longer provided'))
		await user.click(screen.getByRole('button', { name: /save/i }))

		expect(reportMutate).toHaveBeenCalledWith(
			expect.objectContaining({ orgId: 'org_1', serviceId: 'service_1', issueType: 'closed-inactive' })
		)
	})

	it('on success, shows the thank-you message instead of the form', async () => {
		useSessionMock.mockReturnValue({ data: null, status: 'unauthenticated' } as never)
		let onSuccess: (() => void) | undefined
		useCreateReportMock.mockImplementation(((opts: { onSuccess?: () => void }) => {
			onSuccess = opts.onSuccess
			return { mutate: vi.fn(), isPending: false }
		}) as never)

		render(<ReportSubmit itemId='org_1' itemName='Legal Aid Clinic' />)
		onSuccess?.()

		expect(await screen.findByText(/thank you for helping/i)).toBeInTheDocument()
	})

	it('on a failed submit, shows a visible error instead of failing silently', async () => {
		useSessionMock.mockReturnValue({ data: null, status: 'unauthenticated' } as never)
		let onError: ((error: { message: string }) => void) | undefined
		useCreateReportMock.mockImplementation(((opts: { onError?: (error: { message: string }) => void }) => {
			onError = opts.onError
			return { mutate: vi.fn(), isPending: false }
		}) as never)

		render(<ReportSubmit itemId='org_1' itemName='Legal Aid Clinic' />)
		onError?.({ message: 'Something broke' })

		expect(await screen.findByText('Something broke')).toBeInTheDocument()
	})
})
