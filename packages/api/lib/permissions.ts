import { type Permission } from '@weareinreach/db/generated/permission'

/**
 * Define the structure for permission definitions This ensures keys are strings and values are valid Prisma
 * Permissions
 */
type PermissionDefs = Record<string, Permission | Permission[]>

const locations = {
	createNewLocation: 'createLocation',
	createManyNewLocation: 'createLocation',
	updateLocation: 'editAnyLocation',
} satisfies PermissionDefs

const organizations = {
	createNewOrgQuick: 'createOrg',
	createOrgFromDataPortal: 'createOrg',
	attachOrgAttributes: ['editTeamOrg', 'editAnyOrg', 'editSingleOrg'],
	dataPortalManager: 'dataPortalManager',
	// Matches the Organizations page's own gate (dataPortalBasic/Manager/Admin/root, any tier) - same
	// pattern as viewAllReviews/viewAllUsers for their own tables.
	viewAllOrganizations: 'dataPortalBasic',
	// #2115: the org edit page's EditModeBar actions each used to share createNewOrgQuick's own entry
	// (createOrg) - these give Publish/Delete/Reverify their own dedicated keys, so each can later be
	// repointed at its own permission (publishOrg/deleteOrg/reverifyOrg already exist) without touching
	// the others. Still mapped to createOrg for now - no behavior change yet, since nothing has been
	// granted the dedicated permissions. EditModeBar itself (loading the bar) stays on createNewOrgQuick.
	publishOrgFromEditMode: 'createOrg',
	deleteOrgFromEditMode: 'createOrg',
	reverifyOrgFromEditMode: 'createOrg',
} satisfies PermissionDefs

const orgEmails = {
	createNewEmail: 'editSingleOrg',
	updateEmail: 'editSingleOrg',
} satisfies PermissionDefs

const orgHours = {
	createNewHours: ['editAnyOrg', 'createOrg'],
	updateHours: 'editSingleOrg',
} satisfies PermissionDefs

const orgPhone = {
	createNewPhone: ['editAnyOrg', 'createOrg'],
	updatePhone: 'editSingleOrg',
} satisfies PermissionDefs

const orgPhoto = {
	createPhoto: ['editAnyOrg', 'createOrg'],
	updatePhoto: 'editSingleOrg',
} satisfies PermissionDefs

const orgService = {
	createOrgService: ['editAnyOrg', 'createOrg'],
	updateOrgService: ['editAnyOrg'],
	attachServiceAttribute: ['editAnyOrg', 'createOrg'],
	attachServiceTags: ['editAnyOrg', 'createOrg'],
	createServiceArea: ['editAnyOrg', 'createOrg'],
	linkServiceEmail: ['editAnyOrg', 'createOrg'],
	linkServicePhone: ['editAnyOrg', 'createOrg'],
	createAccessInstructions: ['editAnyOrg', 'createOrg'],
} satisfies PermissionDefs

const orgSocialMedia = {
	createNewSocial: ['editAnyOrg', 'createOrg'],
	updateSocialMedia: 'editSingleOrg',
} satisfies PermissionDefs

const orgWebsite = {
	createOrgWebsite: ['editAnyOrg', 'createOrg'],
	updateOrgWebsite: 'editSingleOrg',
} satisfies PermissionDefs

// Manager+ for everything, same tier as the table it's accessed from (Organizations side-nav, matching
// Downloads/Bulk Search & Replace/Contact Cleanup's existing manager-and-above gating).
const orgUrlDuplicateExceptions = {
	viewOrgUrlDuplicateExceptions: 'dataPortalManager',
	createOrgUrlDuplicateException: 'dataPortalManager',
	updateOrgUrlDuplicateException: 'dataPortalManager',
	deleteOrgUrlDuplicateException: 'dataPortalManager',
} satisfies PermissionDefs

const reviews = {
	viewUserReviews: 'viewUserReviews',
	hideUserReview: 'hideUserReview',
	unHideUserReview: 'showUserReview',
	deleteUserReview: 'deleteUserReview',
	undeleteUserReview: 'undeleteUserReview',
	viewAllReviews: 'dataPortalBasic',
} satisfies PermissionDefs

// Basic+ can view the Reports table; changing a report (status, informed, notes) stays at dataPortalManager -
// same view-vs-act split as Reviews (#2106).
const reports = {
	viewAllReports: 'dataPortalBasic',
} satisfies PermissionDefs

const system = {
	createPermission: 'adminPermissions',
	getDetails: 'dataPortalBasic',
} satisfies PermissionDefs

const user = {
	// Use existing valid Permission enum values
	viewAllUsers: 'dataPortalManager',
	// If your enum doesn't have 'assignAdminRole', use the role name itself
	// as the permission string, as checkPermissions handles these strings.
	assignAdminRole: 'dataPortalAdmin',
	updateUserRole: 'adminRoles',
	// Manager+ can toggle access, same tier as viewing this table (forUserTable/viewAllUsers) - the handler
	// itself (mutation.toggleDataPortalAccess.handler.ts) enforces the finer-grained "only at or below your
	// own rank, and only Root can grant/remove Root" rules on top of this gate.
	toggleDataPortalAccess: 'dataPortalManager',
} satisfies PermissionDefs

const permissions = {
	...locations,
	...organizations,
	...orgEmails,
	...orgHours,
	...orgPhone,
	...orgPhoto,
	...orgService,
	...orgSocialMedia,
	...orgWebsite,
	...orgUrlDuplicateExceptions,
	...reviews,
	...reports,
	...system,
	...user,
} satisfies PermissionDefs

/**
 * Helper to get permissions for a procedure
 */
export const getPermissions = (procedure: PermissionedProcedure): { hasPerm: Permission | Permission[] } => ({
	hasPerm: permissions[procedure] as Permission | Permission[],
})

/**
 * Exported types for use in tRPC Meta
 */
export type PermissionedProcedure = keyof typeof permissions
