import { z } from 'zod'

import { prefixedId } from '~api/schemas/idPrefix'
import { webUrlString } from '~api/schemas/webUrl'

export const ZUpdateSchema = z.object({
	id: prefixedId('orgWebsite'),
	data: z
		.object({
			url: webUrlString(),
			isPrimary: z.boolean(),
			published: z.boolean(),
			deleted: z.boolean(),
			organizationId: prefixedId('organization').nullish().catch(undefined),
			orgLocationId: prefixedId('orgLocation').optional().catch(undefined),
			orgLocationOnly: z.boolean(),
		})
		.partial(),
	// Which page this edit is being made from - lets the server independently reject an edit to an item that
	// isn't location-only while it claims to be happening from a location context, mirroring the UI's own
	// existing rule (see LinkedFromOrgNote) that such an item can only be edited from the organization page.
	// Omitted/'org' is always safe and matches every existing real call site.
	editContext: z.enum(['org', 'location']).optional(),
})

export type TUpdateSchema = z.infer<typeof ZUpdateSchema>
