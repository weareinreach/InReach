import { getAuditedClient } from '@weareinreach/db'
import { handleError } from '~api/lib/errorHandler'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TEditModeBarDeleteSchema } from './mutation.EditModeBarDelete.schema'

const EditModeBarDelete = async ({
	ctx,
	input,
}: TRPCHandlerParams<TEditModeBarDeleteSchema, 'protected'>) => {
	try {
		const prisma = getAuditedClient(ctx.actorId)
		const { deleted, orgLocationId, orgServiceId, slug } = input
		switch (true) {
			case !!slug: {
				const result = await prisma.$transaction(async (tx) => {
					const org = await tx.organization.update({
						where: { slug },
						data: { deleted },
						select: { id: true, deleted: true },
					})
					// Deleting an org previously left its locations/services independently "live" - cascades
					// forward on delete only, not on restore, since a location/service may have been deleted
					// separately for its own reason before the org was.
					if (deleted) {
						await tx.orgLocation.updateMany({ where: { orgId: org.id }, data: { deleted: true } })
						await tx.orgService.updateMany({ where: { organizationId: org.id }, data: { deleted: true } })
					}
					return { deleted: org.deleted }
				})
				return result
			}
			case !!orgLocationId: {
				const result = await prisma.orgLocation.update({
					where: { id: orgLocationId },
					data: { deleted },
					select: { deleted: true },
				})
				return result
			}
			case !!orgServiceId: {
				const result = await prisma.orgService.update({
					where: { id: orgServiceId },
					data: { deleted },
					select: { deleted: true },
				})
				return result
			}
			default: {
				throw new Error('Invalid input')
			}
		}
	} catch (error) {
		return handleError(error)
	}
}
export default EditModeBarDelete
