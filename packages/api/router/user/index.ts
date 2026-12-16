import {
	adminProcedure,
	defineRouter,
	importHandler,
	permissionedProcedure,
	protectedProcedure,
	publicProcedure,
} from '~api/lib/trpc'

import * as schema from './schemas'

const NAMESPACE = 'user'

const namespaced = (s: string) => `${NAMESPACE}.${s}`

export const userRouter = defineRouter({
	create: publicProcedure.input(schema.ZCreateSchema).mutation(async (opts) => {
		const handler = await importHandler(namespaced('create'), () => import('./mutation.create.handler'))
		return handler(opts)
	}),
	adminCreate: adminProcedure.input(schema.ZAdminCreateSchema).mutation(async (opts) => {
		const handler = await importHandler(
			namespaced('adminCreate'),
			() => import('./mutation.adminCreate.handler')
		)
		return handler(opts)
	}),
	submitSurvey: publicProcedure.input(schema.ZSubmitSurveySchema).mutation(async (opts) => {
		const handler = await importHandler(
			namespaced('submitSurvey'),
			() => import('./mutation.submitSurvey.handler')
		)
		return handler(opts)
	}),
	getProfile: protectedProcedure.query(async (opts) => {
		const handler = await importHandler(namespaced('getProfile'), () => import('./query.getProfile.handler'))
		return handler(opts)
	}),
	getPermissions: protectedProcedure.query(async (opts) => {
		const handler = await importHandler(
			namespaced('getPermissions'),
			() => import('./query.getPermissions.handler')
		)
		return handler(opts)
	}),
	getOrgPermissions: protectedProcedure.query(async (opts) => {
		const handler = await importHandler(
			namespaced('getOrgPermissions'),
			() => import('./query.getOrgPermissions.handler')
		)
		return handler(opts)
	}),
	getLocationPermissions: protectedProcedure.query(async (opts) => {
		const handler = await importHandler(
			namespaced('getLocationPermissions'),
			() => import('./query.getLocationPermissions.handler')
		)
		return handler(opts)
	}),
	surveyOptions: publicProcedure.query(async () => {
		const handler = await importHandler(
			namespaced('surveyOptions'),
			() => import('./query.surveyOptions.handler')
		)
		return handler()
	}),
	forgotPassword: publicProcedure.input(schema.ZForgotPasswordSchema).mutation(async (opts) => {
		const handler = await importHandler(
			namespaced('forgotPassword'),
			() => import('./mutation.forgotPassword.handler')
		)
		return handler(opts)
	}),
	// Staff-only equivalents of resendCode/forgotPassword above - same Manager+ gate as forUserTable,
	// return the real Cognito outcome instead of the public endpoints' deliberately-generic response.
	adminConfirmUser: permissionedProcedure('viewAllUsers')
		.input(schema.ZAdminConfirmUserSchema)
		.mutation(async (opts) => {
			const handler = await importHandler(
				namespaced('adminConfirmUser'),
				() => import('./mutation.adminConfirmUser.handler')
			)
			return handler(opts)
		}),
	adminResendCode: permissionedProcedure('viewAllUsers')
		.input(schema.ZAdminResendCodeSchema)
		.mutation(async (opts) => {
			const handler = await importHandler(
				namespaced('adminResendCode'),
				() => import('./mutation.adminResendCode.handler')
			)
			return handler(opts)
		}),
	adminResetPassword: permissionedProcedure('viewAllUsers')
		.input(schema.ZAdminResetPasswordSchema)
		.mutation(async (opts) => {
			const handler = await importHandler(
				namespaced('adminResetPassword'),
				() => import('./mutation.adminResetPassword.handler')
			)
			return handler(opts)
		}),
	// Admin+, not Manager - unlike the other staff-only auth actions above, this one can act on another
	// staff member's own account, so it needs the stricter gate plus the target-rank check inside the
	// handler (a Manager being able to set any account's password, including an Admin's, was a real
	// privilege-escalation path).
	adminSetTemporaryPassword: adminProcedure
		.input(schema.ZAdminSetTemporaryPasswordSchema)
		.mutation(async (opts) => {
			const handler = await importHandler(
				namespaced('adminSetTemporaryPassword'),
				() => import('./mutation.adminSetTemporaryPassword.handler')
			)
			return handler(opts)
		}),
	// Public - completes the NEW_PASSWORD_REQUIRED challenge from the temporary password above. Requires
	// knowing the temporary password itself, so (unlike resendCode/forgotPassword) no enumeration risk.
	completeNewPasswordChallenge: publicProcedure
		.input(schema.ZCompleteNewPasswordChallengeSchema)
		.mutation(async (opts) => {
			const handler = await importHandler(
				namespaced('completeNewPasswordChallenge'),
				() => import('./mutation.completeNewPasswordChallenge.handler')
			)
			return handler(opts)
		}),
	troubleLoggingIn: publicProcedure.input(schema.ZTroubleLoggingInSchema).mutation(async (opts) => {
		const handler = await importHandler(
			namespaced('troubleLoggingIn'),
			() => import('./mutation.troubleLoggingIn.handler')
		)
		return handler(opts)
	}),
	confirmAccount: publicProcedure.input(schema.ZConfirmAccountSchema).mutation(async (opts) => {
		const handler = await importHandler(
			namespaced('confirmAccount'),
			() => import('./mutation.confirmAccount.handler')
		)
		return handler(opts)
	}),
	resetPassword: publicProcedure.input(schema.ZResetPasswordSchema).mutation(async (opts) => {
		const handler = await importHandler(
			namespaced('resetPassword'),
			() => import('./mutation.resetPassword.handler')
		)
		return handler(opts)
	}),
	deleteAccount: protectedProcedure.input(schema.ZDeleteAccountSchema).mutation(async ({ input, ctx }) => {
		const handler = await importHandler(
			namespaced('deleteAccount'),
			() => import('./mutation.deleteAccount.handler')
		)
		return handler({ input, ctx })
	}),
	forUserTable: permissionedProcedure('viewAllUsers')
		.input(schema.ZForUserTableSchema)
		.query(async (opts) => {
			const handler = await importHandler(
				namespaced('forUserTable'),
				() => import('./query.forUserTable.handler')
			)
			return handler(opts)
		}),
	searchTypeahead: permissionedProcedure('viewAllUsers')
		.input(schema.ZSearchTypeaheadSchema)
		.query(async (opts) => {
			const handler = await importHandler(
				namespaced('searchTypeahead'),
				() => import('./query.searchTypeahead.handler')
			)
			return handler(opts)
		}),
	resendCode: publicProcedure.input(schema.ZResendCodeSchema).mutation(async (opts) => {
		const handler = await importHandler(
			namespaced('resendCode'),
			() => import('./mutation.resendCode.handler')
		)
		return handler(opts)
	}),
	toggleDataPortalAccess: permissionedProcedure('toggleDataPortalAccess')
		.input(schema.ZToggleDataPortalAccessSchema)
		.mutation(async (opts) => {
			const handler = await importHandler(
				namespaced('toggleDataPortalAccess'),
				() => import('./mutation.toggleDataPortalAccess.handler')
			)
			return handler(opts)
		}),
})
