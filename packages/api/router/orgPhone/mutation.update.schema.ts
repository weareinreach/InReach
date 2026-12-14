import { z } from 'zod'

import { prefixedId } from '~api/schemas/idPrefix'

export const ZUpdateSchema = z.object({
	id: prefixedId('orgPhone'),
	orgId: prefixedId('organization'),
	number: z.string().optional(),
	ext: z.string().nullish(),
	primary: z.boolean().optional(),
	published: z.boolean().optional(),
	deleted: z.boolean().optional(),
	countryId: prefixedId('country').optional(),
	phoneTypeId: prefixedId('phoneType').nullish(),
	locationOnly: z.boolean().optional(),
	serviceOnly: z.boolean().optional(),
	description: z.string().nullish(),
	// Which page this edit is being made from - lets the server independently reject an edit to an item that
	// isn't location-only while it claims to be happening from a location context, mirroring the UI's own
	// existing rule (see LinkedFromOrgNote) that such an item can only be edited from the organization page.
	// Omitted/'org' is always safe and matches every existing real call site.
	editContext: z.enum(['org', 'location']).optional(),
})
export type TUpdateSchema = z.infer<typeof ZUpdateSchema>
