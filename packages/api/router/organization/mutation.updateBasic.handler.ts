import { buildContextUrl, syncDatabaseStringIfChanged } from '@weareinreach/crowdin/api'
import {
	generateId,
	generateNestedFreeTextUpsert,
	generateUniqueSlug,
	getAuditedClient,
	type Prisma,
} from '@weareinreach/db'
import { createLoggerInstance } from '@weareinreach/util/logger'
import { handleError } from '~api/lib/errorHandler'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TUpdateBasicSchema } from './mutation.updateBasic.schema'

const logger = createLoggerInstance('organization.updateBasic')

// Helper function to generate a simple, non-unique slug for comparison
const simpleSlugify = (name: string) =>
	name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')

const updateBasic = async ({ ctx, input }: TRPCHandlerParams<TUpdateBasicSchema, 'protected'>) => {
	try {
		const prisma = getAuditedClient(ctx.actorId)
		const data: Prisma.OrganizationUpdateInput = {}
		const existing = await prisma.organization.findUniqueOrThrow({
			where: { id: input.id },
			select: {
				name: true, // Select the name to compare
				slug: true,
				// Add oldSlugs to the select to get all previous slugs
				oldSlugs: {
					select: { from: true },
				},
				description: { select: { tsKey: { select: { crowdinId: true, key: true, text: true } } } },
			},
		})

		// Extract previous slugs for easier checking
		const previousSlugs = existing.oldSlugs.map((s) => s.from)

		// Tracked separately from data.slug, which Prisma's update-input type allows to be either a plain
		// string or a { set: string } wrapper - this stays a plain string for building the Crowdin context URL.
		let orgSlug = existing.slug

		// Only generate a new slug if the name has actually changed
		if (input.name && input.name !== existing.name) {
			// Create a temporary slug to check if it's the same as the existing one.
			const newSlugCandidate = simpleSlugify(input.name)

			// Check if the new name's slug is either the current slug or a previous slug for this organization.
			if (newSlugCandidate === existing.slug || previousSlugs.includes(newSlugCandidate)) {
				// If the new name results in a slug that was previously used by this organization,
				// we simply update the name and the slug. No new redirect is created in this specific case.
				data.name = input.name
				data.slug = newSlugCandidate
				orgSlug = newSlugCandidate
			} else {
				// If the new name is truly different from all previous slugs,
				// we generate a unique slug and create a redirect.
				const newSlug = await generateUniqueSlug({ name: input.name, id: input.id })
				data.name = input.name
				data.slug = newSlug
				data.oldSlugs = { create: { from: existing.slug, to: newSlug, id: generateId('slugRedirect') } }
				orgSlug = newSlug
			}
		}

		if (input.description) {
			const upsertDescription = generateNestedFreeTextUpsert({
				orgId: input.id,
				type: 'orgDesc',
				text: input.description,
			})
			// Crowdin (a third-party translation service) being unreachable or misconfigured - e.g. no
			// CROWDIN_TOKEN set, the case in local dev - must never block saving the user's own data.
			// This used to be unguarded and inside the same try/catch as the actual database write below,
			// so a Crowdin failure aborted the whole mutation before `prisma.organization.update()` ever
			// ran: the description (and often the name too, since both are always submitted together)
			// silently never persisted, with no visible error - confirmed live, not just theorized.
			try {
				const crowdinId = await syncDatabaseStringIfChanged({
					key: existing.description?.tsKey.key ?? upsertDescription.upsert.create.tsKey.create.key,
					newText: upsertDescription.upsert.create.tsKey.create.text,
					previousText: existing.description?.tsKey.text,
					previousCrowdinId: existing.description?.tsKey.crowdinId,
					context: buildContextUrl(orgSlug),
				})
				if (crowdinId) {
					upsertDescription.upsert.create.tsKey.create.crowdinId = crowdinId
					upsertDescription.upsert.update.tsKey.update.crowdinId = crowdinId
				}
			} catch (crowdinError) {
				logger.error(crowdinError)
			}
			data.description = upsertDescription
		}
		const update = await prisma.organization.update({
			where: { id: input.id },
			select: {
				name: true,
				slug: true,
			},
			data,
		})
		return update
	} catch (error) {
		return handleError(error)
	}
}
export default updateBasic
