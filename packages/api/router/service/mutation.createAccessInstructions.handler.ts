import { buildContextUrl, syncDatabaseStringIfChanged } from '@weareinreach/crowdin/api'
import { getAuditedClient } from '@weareinreach/db'
import { createLoggerInstance } from '@weareinreach/util/logger'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TCreateAccessInstructionsSchema } from './mutation.createAccessInstructions.schema'

const logger = createLoggerInstance('service.createAccessInstructions')

const createAccessInstructions = async ({
	ctx,
	input,
}: TRPCHandlerParams<TCreateAccessInstructionsSchema, 'protected'>) => {
	const prisma = getAuditedClient(ctx.actorId)

	const { orgId, attributeSupplement, freeText, translationKey } = input

	// Crowdin sync (a network call to a third party) must not happen inside the DB transaction below -
	// Prisma's interactive transactions have a ~5s timeout, and holding it open across an external API
	// call risks "Transaction already closed" once Crowdin is slow to respond. Crowdin being unreachable or
	// misconfigured must also never block saving the user's own data (see organization.updateBasic) - a
	// failed sync just leaves crowdinId unset, which self-heals the next time this is edited.
	if (translationKey) {
		const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { slug: true } })
		try {
			const crowdinId = await syncDatabaseStringIfChanged({
				key: translationKey.data.key,
				newText: translationKey.data.text,
				context: buildContextUrl(org.slug),
			})
			if (crowdinId) {
				translationKey.data.crowdinId = crowdinId
			}
		} catch (crowdinError) {
			logger.error(crowdinError)
		}
	}

	const result = await prisma.$transaction(async (tx) => {
		const tKey = translationKey ? await tx.translationKey.create(translationKey) : undefined
		const fText = freeText ? await tx.freeText.create(freeText) : undefined
		const aSupp = attributeSupplement ? await tx.attributeSupplement.create(attributeSupplement) : undefined
		return {
			translationKey: tKey,
			freeText: fText,
			attributeSupplement: aSupp,
		}
	})
	return result
}
export default createAccessInstructions
