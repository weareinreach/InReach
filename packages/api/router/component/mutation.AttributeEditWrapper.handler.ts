import { removeSingleKey } from '@weareinreach/crowdin/api'
import { getAuditedClient } from '@weareinreach/db'
import { createLoggerInstance } from '@weareinreach/util/logger'
import { handleError } from '~api/lib/errorHandler'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TAttributeEditWrapperSchema } from './mutation.AttributeEditWrapper.schema'

const logger = createLoggerInstance('component.AttributeEditWrapper')

const AttributeEditWrapper = async ({
	ctx,
	input,
}: TRPCHandlerParams<TAttributeEditWrapperSchema, 'protected'>) => {
	try {
		const prisma = getAuditedClient(ctx.actorId)

		const { id, action } = input
		if (action === 'delete') {
			const existing = await prisma.attributeSupplement.findUniqueOrThrow({
				where: { id },
				select: {
					text: { select: { key: true, ns: true, tsKey: { select: { crowdinId: true } } } },
				},
			})

			// Deleting the AttributeSupplement alone left its linked FreeText/TranslationKey (and the
			// underlying Crowdin string) orphaned - same bug class as the 2,143-row orphan cleanup already
			// documented in docs/Crowdin/README.md. Deleting the TranslationKey instead cascades (TranslationKey
			// -> FreeText -> AttributeSupplement, per the schema's onDelete: Cascade chain) to remove all three
			// DB rows together; falls back to a direct delete when there was no custom text to begin with.
			const deleteResult = existing.text
				? await prisma.translationKey.delete({
						where: { ns_key: { ns: existing.text.ns, key: existing.text.key } },
					})
				: await prisma.attributeSupplement.delete({ where: { id } })

			const crowdinId = existing.text?.tsKey.crowdinId
			if (crowdinId) {
				try {
					await removeSingleKey({ crowdinId, isDatabaseString: true })
				} catch (crowdinError) {
					logger.error(crowdinError)
				}
			}
			return deleteResult
		}

		const current = await prisma.attributeSupplement.findUniqueOrThrow({
			where: { id },
			select: { active: true },
		})
		const updateResult = await prisma.attributeSupplement.update({
			where: { id },
			data: { active: !current.active },
		})
		return updateResult
	} catch (error) {
		return handleError(error)
	}
}
export default AttributeEditWrapper
