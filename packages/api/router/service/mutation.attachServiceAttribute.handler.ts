import { addSingleKey, buildContextUrl } from '@weareinreach/crowdin/api'
import { getAuditedClient } from '@weareinreach/db'
import { createLoggerInstance } from '@weareinreach/util/logger'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TAttachServiceAttributeSchema } from './mutation.attachServiceAttribute.schema'

const logger = createLoggerInstance('service.attachServiceAttribute')

const attachServiceAttribute = async ({
	ctx,
	input,
}: TRPCHandlerParams<TAttachServiceAttributeSchema, 'protected'>) => {
	const prisma = getAuditedClient(ctx.actorId)
	const { orgId, attributeSupplement, freeText, translationKey } = input

	// Crowdin sync (a network call to a third party) must not happen inside the DB transaction below -
	// Prisma's interactive transactions have a ~5s timeout, and holding it open across an external API
	// call risks "Transaction already closed" once Crowdin is slow to respond. A Crowdin failure here
	// (unreachable/misconfigured, same convention as organization.updateBasic/service.create) must never
	// block saving the attribute itself - it used to be unguarded, so it threw and aborted the whole
	// attach before any DB write happened.
	if (translationKey) {
		const { slug } = await prisma.organization.findUniqueOrThrow({
			where: { id: orgId },
			select: { slug: true },
		})
		try {
			const crowdin = await addSingleKey({
				isDatabaseString: true,
				key: translationKey.data.key,
				text: translationKey.data.text,
				context: buildContextUrl(slug),
			})
			translationKey.data.crowdinId = crowdin.id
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
export default attachServiceAttribute
