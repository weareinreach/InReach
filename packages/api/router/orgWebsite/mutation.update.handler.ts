import * as R from 'remeda'

import { getAuditedClient } from '@weareinreach/db'
import { assertEditableFromContext } from '~api/lib/assertEditableFromContext'
import { buildUpsertData } from '~api/lib/buildUpsertData'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TUpdateSchema } from './mutation.update.schema'

const update = async ({ ctx, input }: TRPCHandlerParams<TUpdateSchema, 'protected'>) => {
	const prisma = getAuditedClient(ctx.actorId)
	const {
		data: { orgLocationId, organizationId, url, ...data },
		id,
		editContext,
	} = input

	// This handler doubles as a create path (the upsert() call below, when url is a string) for a brand-new id
	// - findUnique (not findUniqueOrThrow) so a not-yet-existing record doesn't trip over a guard meant for
	// existing ones; there's nothing to protect yet when it's actually a create.
	const existingForGuard = await prisma.orgWebsite.findUnique({
		where: { id },
		select: { orgLocationOnly: true },
	})
	if (existingForGuard) {
		assertEditableFromContext(editContext, existingForGuard.orgLocationOnly)
	}

	const relationUpdates = {
		...(orgLocationId && {
			locations: {
				upsert: {
					where: { orgLocationId_orgWebsiteId: { orgLocationId, orgWebsiteId: id } },
					create: { orgLocationId },
					update: { orgLocationId },
				},
			},
		}),
		...(organizationId && { organization: { connect: { id: organizationId } } }),
	}

	const result = await prisma.$transaction(async (tx) => {
		if (R.isString(url)) {
			// `url` must reach both the create and update branches below - keeping it in the shared `scalars`
			// object (not just the create branch) is what buildUpsertData guarantees; this used to be
			// destructured into create only, so editing an existing website's url silently never saved.
			const upsertData = buildUpsertData(
				{ ...data, url },
				{
					create: {
						id,
						...(orgLocationId && { locations: { create: { orgLocationId } } }),
						...(organizationId && { organization: { connect: { id: organizationId } } }),
					},
					update: relationUpdates,
				}
			)
			const upserted = await tx.orgWebsite.upsert({
				where: { id },
				create: upsertData.create,
				update: upsertData.update,
			})
			return upserted
		} else {
			const updated = await tx.orgWebsite.update({ where: { id }, data: { ...data, ...relationUpdates } })
			return updated
		}
	})
	return result
}
export default update
