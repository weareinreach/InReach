import { buildContextUrl, syncDatabaseStringIfChanged } from '@weareinreach/crowdin/api'
import { generateId, generateNestedFreeText, getAuditedClient } from '@weareinreach/db'
import { createLoggerInstance } from '@weareinreach/util/logger'
import { connectOneId } from '~api/schemas/nestedOps'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TCreateSchema } from './mutation.create.schema'

const logger = createLoggerInstance('orgWebsite.create')

const create = async ({ ctx, input }: TRPCHandlerParams<TCreateSchema, 'protected'>) => {
	const prisma = getAuditedClient(ctx.actorId)
	const { data, orgId } = input
	const id = generateId('orgWebsite')
	const description = data.description
		? generateNestedFreeText({ orgId, itemId: id, text: data.description, type: 'websiteDesc' })
		: undefined

	const { url, isPrimary, published, organizationId, orgLocationId, orgLocationOnly } = data

	// Crowdin sync (a network call to a third party) must not happen inside the DB transaction below -
	// Prisma's interactive transactions have a ~5s timeout, and holding it open across an external API
	// call risks "Transaction already closed" once Crowdin is slow to respond. Crowdin being unreachable or
	// misconfigured must also never block saving the user's own data (see organization.updateBasic) - a
	// failed sync just leaves crowdinId unset, which self-heals the next time this website is edited.
	if (description) {
		const { slug } = await prisma.organization.findUniqueOrThrow({
			where: { id: orgId },
			select: { slug: true },
		})
		try {
			const crowdinId = await syncDatabaseStringIfChanged({
				key: description.create.tsKey.create.key,
				newText: description.create.tsKey.create.text,
				context: buildContextUrl(slug, orgLocationId),
			})
			if (crowdinId) {
				description.create.tsKey.create.crowdinId = crowdinId
			}
		} catch (crowdinError) {
			logger.error(crowdinError)
		}
	}

	const result = await prisma.$transaction(async (tx) => {
		const newRecord = await tx.orgWebsite.create({
			data: {
				id,
				url,
				isPrimary,
				published,
				orgLocationOnly,
				description,
				organization: connectOneId(organizationId),
				locations: orgLocationId ? { create: { orgLocationId } } : undefined,
			},
			select: { id: true },
		})
		return newRecord
	})
	return result
}
export default create
