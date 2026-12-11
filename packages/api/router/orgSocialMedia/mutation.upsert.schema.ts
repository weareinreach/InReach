import { z } from 'zod'

import { prefixedId } from '~api/schemas/idPrefix'
import { webUrlString } from '~api/schemas/webUrl'

const base = z
	.object({
		id: prefixedId('orgSocialMedia'),
		username: z.string(),
		url: webUrlString(),
		published: z.boolean(),
		deleted: z.boolean(),
		serviceId: z.string(),
		organizationId: prefixedId('organization').nullable(),
		orgLocationId: prefixedId('orgLocation').nullable(),
		orgLocationOnly: z.boolean(),
		// Which page this edit is being made from - lets the server independently reject an edit to an item
		// that isn't location-only while it claims to be happening from a location context, mirroring the UI's
		// own existing rule (see LinkedFromOrgNote) that such an item can only be edited from the organization
		// page. Omitted/'org' is always safe and matches every existing real call site.
		editContext: z.enum(['org', 'location']),
	})
	.partial()

const create = z
	.object({ operation: z.literal('create') })
	.merge(base.required({ url: true, serviceId: true }))
const update = z
	.object({
		operation: z.literal('update'),
	})
	.merge(base.required({ id: true }))
export const ZUpsertSchema = z.discriminatedUnion('operation', [create, update])
export type TUpsertSchema = z.infer<typeof ZUpsertSchema>
export type Create = z.infer<typeof create>
export type Update = z.infer<typeof update>
