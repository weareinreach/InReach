import { TRPCError } from '@trpc/server'

/**
 * Server-side counterpart to the UI's existing LinkedFromOrgNote rule: an item that isn't location-only
 * conceptually belongs at the organization level and can only be edited from the organization page. The UI
 * already enforces this by never rendering an edit affordance for such an item on a location page, but that
 * alone doesn't stop a direct call claiming `editContext: 'location'`. `editContext` is self-reported by the
 * caller - this isn't a hard security boundary, just a real check instead of none at all.
 */
export const assertEditableFromContext = (
	editContext: 'org' | 'location' | undefined,
	isLocationOnly: boolean
) => {
	if (editContext === 'location' && !isLocationOnly) {
		throw new TRPCError({
			code: 'FORBIDDEN',
			message: 'This item is linked from the organization and can only be edited from the organization page.',
		})
	}
}
