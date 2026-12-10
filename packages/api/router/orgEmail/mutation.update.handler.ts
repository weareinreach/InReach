import { buildContextUrl, syncDatabaseStringIfChanged } from '@weareinreach/crowdin/api'
import { generateNestedFreeTextUpsert, getAuditedClient } from '@weareinreach/db'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TUpdateSchema } from './mutation.update.schema'

const select = {
	id: true,
	deleted: true,
	description: { select: { tsKey: { select: { text: true, key: true, ns: true } } } },
	descriptionId: true,
	email: true,
	firstName: true,
	lastName: true,
	locationOnly: true,
	primary: true,
	published: true,
	serviceOnly: true,
	titleId: true,
} as const
const update = async ({ ctx, input }: TRPCHandlerParams<TUpdateSchema, 'protected'>) => {
	const prisma = getAuditedClient(ctx.actorId)
	const { id, orgId, description, descriptionId, titleId, email, linkLocationId, ...record } = input

	const updateDescriptionText = description
		? generateNestedFreeTextUpsert({
				orgId,
				type: 'emailDesc',
				itemId: id,
				freeTextId: descriptionId,
				text: description,
			})
		: undefined

	// Crowdin sync (a network call to a third party) must not happen inside the DB transaction below -
	// Prisma's interactive transactions have a ~5s timeout, and holding it open across an external API
	// call risks "Transaction already closed" once Crowdin is slow to respond.
	if (updateDescriptionText) {
		const { slug } = await prisma.organization.findUniqueOrThrow({
			where: { id: orgId },
			select: { slug: true },
		})
		const existing = await prisma.orgEmail.findUnique({
			where: { id },
			select: { description: { select: { tsKey: { select: { text: true, crowdinId: true } } } } },
		})
		const crowdinId = await syncDatabaseStringIfChanged({
			key: updateDescriptionText.upsert.create.tsKey.create.key,
			newText: updateDescriptionText.upsert.create.tsKey.create.text,
			previousText: existing?.description?.tsKey.text,
			previousCrowdinId: existing?.description?.tsKey.crowdinId,
			context: buildContextUrl(slug, linkLocationId ?? undefined),
		})
		if (crowdinId) {
			updateDescriptionText.upsert.create.tsKey.create.crowdinId = crowdinId
			updateDescriptionText.upsert.update.tsKey.update.crowdinId = crowdinId
		}
	}

	const result = await prisma.$transaction(async (tx) => {
		// A description sent as empty means "remove it" (same as orgPhone.upsert) - only when one exists, since a
		// nested delete of a missing record throws.
		const clearDescription =
			(description === null || description === '') &&
			Boolean(
				(await tx.orgEmail.findUnique({ where: { id }, select: { descriptionId: true } }))?.descriptionId
			)
		const descriptionUpdate = updateDescriptionText ?? (clearDescription ? { delete: true } : undefined)
		const updated = email
			? await tx.orgEmail.upsert({
					where: { id },
					create: {
						id,
						email,
						...record,
						// Added from a location's page: it belongs to that location, so mark it location-only - the
						// same thing orgWebsite/orgSocialMedia do for items created from a location.
						...(linkLocationId ? { locationOnly: true } : {}),
						description: updateDescriptionText ? { create: updateDescriptionText.upsert.create } : undefined,
						...(linkLocationId
							? {
									locations: {
										createMany: { data: [{ orgLocationId: linkLocationId }], skipDuplicates: true },
									},
								}
							: {
									organization: { createMany: { data: [{ organizationId: orgId }], skipDuplicates: true } },
								}),
					},
					update: {
						...record,
						description: descriptionUpdate,
						title: titleId ? { connect: { id: titleId } } : undefined,
					},
					select,
				})
			: await tx.orgEmail.update({
					where: { id },
					data: {
						...record,
						description: descriptionUpdate,
						title: titleId ? { connect: { id: titleId } } : undefined,
					},
					select,
				})
		return updated
	})

	const { description: updatedDescription, ...rest } = result

	const reformatted = {
		...rest,
		description: updatedDescription ? updatedDescription.tsKey.text : null,
	}

	return reformatted
}
export default update
