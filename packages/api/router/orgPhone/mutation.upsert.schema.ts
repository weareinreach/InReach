import { z } from 'zod'

import { prefixedId } from '~api/schemas/idPrefix'

const base = z
	.object({
		id: prefixedId('orgPhone'),
		orgId: prefixedId('organization'),
		number: z.string(),
		ext: z.string().nullable(),
		primary: z.boolean(),
		published: z.boolean(),
		deleted: z.boolean(),
		countryId: prefixedId('country'),
		phoneTypeId: prefixedId('phoneType').nullable(),
		locationOnly: z.boolean(),
		serviceOnly: z.boolean(),
		description: z.string().nullable(),
		// Create only: the location the phone was added from. Linked in the same transaction as the create,
		// so the phone can't end up saved without it (#2100). Ignored on update - linking or unlinking an
		// existing phone goes through `orgPhone.locationLink`.
		orgLocationId: prefixedId('orgLocation').nullable(),
		// Which page this edit is being made from - lets the server independently reject an edit to an item
		// that isn't location-only while it claims to be happening from a location context, mirroring the
		// UI's own existing rule (see LinkedFromOrgNote) that such an item can only be edited from the
		// organization page. Omitted/'org' is always safe and matches every existing real call site.
		editContext: z.enum(['org', 'location']),
	})
	.partial()

const create = z
	.object({
		operation: z.literal('create'),
	})
	.merge(base.required({ number: true, countryId: true, orgId: true }))
const update = z
	.object({
		operation: z.literal('update'),
	})
	.merge(base.required({ id: true }))
export type Create = z.infer<typeof create>
export type Update = z.infer<typeof update>
export const ZUpsertSchema = z.discriminatedUnion('operation', [create, update]).superRefine((data, ctx) => {
	// A phone type is required whenever a number is present in this submission - matches the "no more
	// Custom Text" design: every phone always connects to a real, existing PhoneType.
	if (data.number && !data.phoneTypeId) {
		ctx.addIssue({ code: 'custom', path: ['phoneTypeId'], message: 'A phone type is required' })
	}
})
export type TUpsertSchema = z.infer<typeof ZUpsertSchema>
