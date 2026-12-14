import { TRPCError } from '@trpc/server'
import SocialLinks from 'social-links'

import { generateId, getAuditedClient } from '@weareinreach/db'
import { assertEditableFromContext } from '~api/lib/assertEditableFromContext'
import { buildUpsertData } from '~api/lib/buildUpsertData'
import { handleError } from '~api/lib/errorHandler'
import { connectOne, connectOneId, connectOrDisconnectId, createOne } from '~api/schemas/nestedOps'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type Create, type TUpsertSchema } from './mutation.upsert.schema'

const socialLinkValidator = new SocialLinks()

type CreateData = Pick<Create, 'deleted' | 'published' | 'orgLocationOnly'>

const upsert = async ({ ctx, input }: TRPCHandlerParams<TUpsertSchema, 'protected'>) => {
	try {
		const prisma = getAuditedClient(ctx.actorId)
		const {
			operation,
			id: passedId,
			url,
			username: passedUsername,
			orgLocationId,
			organizationId,
			serviceId,
			editContext,
			...data
		} = input
		const isCreateData = (op: 'create' | 'update', inputData: typeof data): inputData is CreateData =>
			op === 'create'
		const isCreate = operation === 'create'
		const id = isCreate ? (passedId ?? generateId('orgSocialMedia')) : passedId

		if (!isCreate) {
			const { orgLocationOnly: currentLocationOnly } = await prisma.orgSocialMedia.findUniqueOrThrow({
				where: { id },
				select: { orgLocationOnly: true },
			})
			assertEditableFromContext(editContext, currentLocationOnly)
		}

		let username = passedUsername

		if (url && !passedUsername) {
			const detectedService = socialLinkValidator.detectProfile(url)
			username = socialLinkValidator.getProfileId(detectedService, url)
		}

		const hasNeededFields =
			typeof url === 'string' && typeof username === 'string' && typeof serviceId === 'string'

		// A create submitted without url/username/serviceId previously fell through to the update branch
		// using an id that was just generated and never persisted, surfacing a confusing "record not found"
		// instead of a clear validation error.
		if (isCreate && !hasNeededFields) {
			throw new TRPCError({
				code: 'BAD_REQUEST',
				message: 'url, username, and serviceId are required to create',
			})
		}

		// `url`/`username`/`organizationId`/`serviceId` must reach both branches below - keeping them in the
		// shared `scalars` object (not just the create branch) is what buildUpsertData guarantees; these used
		// to be destructured into create only, so editing any of them on an existing entry silently never
		// saved. `orgLocationId` is deliberately left out of the update branch - location linking on an
		// existing record goes through the dedicated locationLink handler, not through here.
		//
		// Both `create` and `update` object literals below are evaluated eagerly regardless of which branch
		// actually runs (buildUpsertData just merges plain objects), so neither can use a helper that throws
		// on a value that's only guaranteed present in the other branch - `service` uses the non-throwing
		// connectOneId here (not connectOneIdRequired), since serviceId is legitimately absent on most updates.
		const upsertData = buildUpsertData(
			{ ...data, url: url as string, username: username as string },
			{
				create: {
					id,
					organization: connectOne(organizationId, 'id'),
					// Typed as always-present: hasNeededFields already guarantees serviceId is a real string by
					// the time this is actually used to create a record (the ternary below gates on it) - using
					// the non-throwing connectOneId here only to survive this object's eager evaluation even when
					// the update branch (where serviceId is legitimately absent) is what actually runs.
					service: connectOneId(serviceId) as { connect: { id: string } },
					locations: createOne(orgLocationId, 'orgLocationId'),
				},
				update: {
					organization: connectOrDisconnectId(organizationId),
					service: connectOneId(serviceId),
				},
			}
		)

		const result =
			isCreateData(operation, data) && hasNeededFields
				? await prisma.orgSocialMedia.create({ data: upsertData.create })
				: await prisma.orgSocialMedia.update({ where: { id }, data: upsertData.update })

		return result
	} catch (error) {
		return handleError(error)
	}
}
export default upsert
