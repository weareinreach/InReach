import { buildContextUrl, syncDatabaseStringIfChanged } from '@weareinreach/crowdin/api'
import { generateNestedFreeTextUpsert, getAuditedClient } from '@weareinreach/db'
import { assertEditableFromContext } from '~api/lib/assertEditableFromContext'
import { buildUpsertData } from '~api/lib/buildUpsertData'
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
	locations: { select: { orgLocationId: true, location: { select: { name: true } } } },
	primary: true,
	published: true,
	serviceOnly: true,
	titleId: true,
} as const
const update = async ({ ctx, input }: TRPCHandlerParams<TUpdateSchema, 'protected'>) => {
	const prisma = getAuditedClient(ctx.actorId)
	const { id, orgId, description, descriptionId, titleId, email, linkLocationId, editContext, ...record } =
		input

	// This handler doubles as a create path (the upsert() call below) for a brand-new id - findUnique (not
	// findUniqueOrThrow) so a not-yet-existing record doesn't trip over a guard meant for existing ones; there's
	// nothing to protect yet when it's actually a create.
	const existingForGuard = await prisma.orgEmail.findUnique({ where: { id }, select: { locationOnly: true } })
	if (existingForGuard) {
		assertEditableFromContext(editContext, existingForGuard.locationOnly)
	}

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
		// `email` must reach both the create and update branches below - keeping it in the shared `scalars`
		// object (not just the create branch) is what buildUpsertData guarantees; this used to be destructured
		// into create only, so editing an existing email's address silently never saved.
		const scalars = { ...record, email: email as string }
		const upsertData = buildUpsertData(scalars, {
			create: {
				id,
				// Added from a location's page: it belongs to that location, so mark it location-only - the
				// same thing orgWebsite/orgSocialMedia do for items created from a location.
				...(linkLocationId ? { locationOnly: true } : {}),
				description: updateDescriptionText ? { create: updateDescriptionText.upsert.create } : undefined,
				...(linkLocationId
					? { locations: { createMany: { data: [{ orgLocationId: linkLocationId }], skipDuplicates: true } } }
					: { organization: { createMany: { data: [{ organizationId: orgId }], skipDuplicates: true } } }),
			},
			update: {
				description: descriptionUpdate,
				title: titleId ? { connect: { id: titleId } } : undefined,
			},
		})
		const updated = email
			? await tx.orgEmail.upsert({
					where: { id },
					create: upsertData.create,
					update: upsertData.update,
					select,
				})
			: await tx.orgEmail.update({ where: { id }, data: upsertData.update, select })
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
