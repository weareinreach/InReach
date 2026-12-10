import { buildContextUrl, syncDatabaseStringIfChanged } from '@weareinreach/crowdin/api'
import { getAuditedClient } from '@weareinreach/db'
import { createLoggerInstance } from '@weareinreach/util/logger'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TCreateSchema } from './mutation.create.schema'

const logger = createLoggerInstance('orgEmail.create')

const create = async ({ ctx, input }: TRPCHandlerParams<TCreateSchema, 'protected'>) => {
	const prisma = getAuditedClient(ctx.actorId)
	const { orgId, data } = input

	// Crowdin sync (a network call to a third party) must not happen inside the DB transaction below -
	// Prisma's interactive transactions have a ~5s timeout, and holding it open across an external API
	// call risks "Transaction already closed" once Crowdin is slow to respond. Crowdin being unreachable or
	// misconfigured must also never block saving the user's own data (see organization.updateBasic) - a
	// failed sync just leaves crowdinId unset, which self-heals the next time this email is edited.
	if (data.description) {
		const { slug } = await prisma.organization.findUniqueOrThrow({
			where: { id: orgId },
			select: { slug: true },
		})
		try {
			const crowdinId = await syncDatabaseStringIfChanged({
				key: data.description.create.tsKey.create.key,
				newText: data.description.create.tsKey.create.text,
				context: buildContextUrl(slug),
			})
			if (crowdinId) {
				data.description.create.tsKey.create.crowdinId = crowdinId
			}
		} catch (crowdinError) {
			logger.error(crowdinError)
		}
	}

	const result = await prisma.$transaction(async (tx) => {
		const newEmail = await tx.orgEmail.create({
			data,
			select: { id: true },
		})
		return newEmail
	})
	return result
}
export default create
