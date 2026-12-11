import invariant from 'tiny-invariant'

import { addSingleKey, buildContextUrl } from '@weareinreach/crowdin/api'
import { getAuditedClient } from '@weareinreach/db'
import { createLoggerInstance } from '@weareinreach/util/logger'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TCreateSchema } from './mutation.create.schema'

const logger = createLoggerInstance('orgPhone.create')

const create = async ({ ctx, input }: TRPCHandlerParams<TCreateSchema, 'protected'>) => {
	const prisma = getAuditedClient(ctx.actorId)
	const { orgId, data } = input

	// Crowdin sync (a network call to a third party) must not happen inside the DB transaction below -
	// Prisma's interactive transactions have a ~5s timeout, and holding it open across an external API
	// call risks "Transaction already closed" once Crowdin is slow to respond.
	//
	// Each Crowdin call below is individually guarded, not allowed to abort the write - see
	// organization.updateBasic for the same convention. A Crowdin hiccup must not block creating a
	// phone number; the corresponding crowdinId is simply left unset when it fails.
	if (data.description) {
		const { slug } = await prisma.organization.findUniqueOrThrow({
			where: { id: orgId },
			select: { slug: true },
		})
		try {
			const crowdinDesc = await addSingleKey({
				isDatabaseString: true,
				key: data.description.create.tsKey.create.key,
				text: data.description.create.tsKey.create.text,
				context: buildContextUrl(slug),
			})
			data.description.create.tsKey.create.crowdinId = crowdinDesc.id
		} catch (crowdinError) {
			logger.error(crowdinError)
		}
	}
	if (data.phoneType?.create) {
		invariant(data.phoneType.create.key?.create)
		invariant(data.phoneType.create.key.create.namespace?.connect?.name)
		try {
			const crowdinPhoneType = await addSingleKey({
				isDatabaseString: false,
				key: data.phoneType.create.key.create.key,
				text: data.phoneType.create.key.create.text,
				ns: data.phoneType.create.key.create.namespace.connect.name as 'phone-type',
			})
			data.phoneType.create.key.create.crowdinId = crowdinPhoneType.id
		} catch (crowdinError) {
			logger.error(crowdinError)
		}
	}

	const result = await prisma.$transaction(async (tx) => {
		const newPhone = await tx.orgPhone.create({
			data,
			select: { id: true },
		})
		return newPhone
	})
	return result
}
export default create
