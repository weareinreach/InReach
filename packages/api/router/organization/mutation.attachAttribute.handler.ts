import { TRPCError } from '@trpc/server'

import { addSingleKeyFromNestedFreetextCreate, buildContextUrl } from '@weareinreach/crowdin/api'
import { generateNestedFreeText, getAuditedClient } from '@weareinreach/db'
import { createLoggerInstance } from '@weareinreach/util/logger'
import { connectOneId, connectOneIdRequired } from '~api/schemas/nestedOps'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type TAttachAttributeSchema } from './mutation.attachAttribute.schema'

const logger = createLoggerInstance('organization.attachAttribute')

const attachAttribute = async ({ ctx, input }: TRPCHandlerParams<TAttachAttributeSchema, 'protected'>) => {
	const prisma = getAuditedClient(ctx.actorId)
	const { locationId, organizationId, serviceId } = input

	// `Prisma.XOR`-style `{ id: undefined }` in a nested filter is dropped, not treated as "match
	// nothing" - `OR: [{ locations: { some: { id: locationId } } }, ...]` with `locationId` undefined
	// silently degrades to "any org with any location" instead of failing. Building the OR clause only
	// from the ids that are actually present keeps an all-undefined/nonexistent input from matching an
	// arbitrary, unrelated organization - it now either matches the real one or finds none at all.
	const orgLookupFilter = [
		locationId ? { locations: { some: { id: locationId } } } : null,
		serviceId ? { services: { some: { id: serviceId } } } : null,
	].filter((clause) => clause !== null)

	if (!organizationId && orgLookupFilter.length === 0) {
		throw new TRPCError({
			code: 'NOT_FOUND',
			message: 'attachAttribute requires a valid organizationId, locationId, or serviceId',
		})
	}

	const { id: orgId, slug: orgSlug } = organizationId
		? await prisma.organization.findUniqueOrThrow({
				where: { id: organizationId },
				select: { id: true, slug: true },
			})
		: await prisma.organization.findFirstOrThrow({
				where: { OR: orgLookupFilter },
				select: {
					id: true,
					slug: true,
				},
			})

	const freeText = input.text
		? generateNestedFreeText({ orgId, text: input.text, type: 'attSupp', itemId: input.id })
		: undefined

	// Crowdin sync (a network call to a third party) must not happen inside the DB transaction below -
	// Prisma's interactive transactions have a ~5s timeout, and holding it open across an external API
	// call risks "Transaction already closed" once Crowdin is slow to respond. A Crowdin failure here must
	// never block attaching the attribute itself (see organization.updateBasic for the same convention) -
	// this used to be unguarded.
	if (freeText) {
		try {
			const { id: crowdinId } = await addSingleKeyFromNestedFreetextCreate(
				freeText,
				buildContextUrl(orgSlug, locationId)
			)
			freeText.create.tsKey.create.crowdinId = crowdinId
		} catch (crowdinError) {
			logger.error(crowdinError)
		}
	}

	const batchedUpdate = await prisma.$transaction(async (tx) => {
		const result = await tx.attributeSupplement.create({
			data: {
				id: input.id,
				attribute: connectOneIdRequired(input.attributeId),
				organization: connectOneId(organizationId),
				country: connectOneId(input.countryId),
				govDist: connectOneId(input.govDistId),
				language: connectOneId(input.languageId),
				service: connectOneId(serviceId),
				location: connectOneId(locationId),
				boolean: input.boolean,
				data: input.data,
				text: freeText,
			},
			select: {
				id: true,
			},
		})
		return result
	})
	return batchedUpdate
}
export default attachAttribute
