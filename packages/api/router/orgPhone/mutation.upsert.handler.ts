import { TRPCError } from '@trpc/server'

import { buildContextUrl, syncDatabaseStringIfChanged } from '@weareinreach/crowdin/api'
import {
	generateId,
	generateNestedFreeText,
	generateNestedFreeTextUpsert,
	getAuditedClient,
	Prisma,
	slug,
} from '@weareinreach/db'
import { handleError } from '~api/lib/errorHandler'
import {
	connectOne,
	connectOneRequired,
	connectOrDisconnectId,
	createOne,
	createOneRequired,
} from '~api/schemas/nestedOps'
import { type TRPCHandlerParams } from '~api/types/handler'

import { type Create, type TUpsertSchema } from './mutation.upsert.schema'

type CreateData = Pick<
	Create,
	'number' | 'deleted' | 'ext' | 'locationOnly' | 'primary' | 'published' | 'serviceOnly'
>
const upsert = async ({ ctx, input }: TRPCHandlerParams<TUpsertSchema, 'protected'>) => {
	try {
		const prisma = getAuditedClient(ctx.actorId)
		const {
			operation,
			id: passedId,
			countryId,
			description: desc,
			orgId,
			phoneTypeId: passedPhoneTypeId,
			phoneTypeNew,
			orgLocationId,
			...data
		} = input

		const isCreateData = (op: 'create' | 'update', inputData: typeof data): inputData is CreateData =>
			op === 'create'
		const isCreate = isCreateData(operation, data)
		const id = passedId ?? generateId('orgPhone')

		// Resolve `phoneTypeNew` (the client typed something that didn't match an existing type) to a real
		// PhoneType id - redirect to an existing type on a case-insensitive exact match rather than creating
		// a duplicate (e.g. someone typing "main" when "Main" already exists), otherwise create a new one on
		// the spot. There's no pending/review queue for this - the fuzzy-match suggestions shown client-side
		// before submit are the safety net against typos turning into stray new types, not a server-side gate.
		// Preserves the existing three-way distinction `connectOrDisconnectId` relies on below: omitted
		// (leave the relation untouched) vs. explicit `null` (disconnect) vs. a real id (connect) - only
		// coalesce to a real id when `phoneTypeNew` actually resolves to one, never force `undefined` to
		// `null` just because this variable needs reassigning.
		let phoneTypeId = passedPhoneTypeId
		if (!phoneTypeId && phoneTypeNew) {
			const trimmed = phoneTypeNew.trim()
			const existingType = await prisma.phoneType.findFirst({
				where: { type: { equals: trimmed, mode: 'insensitive' } },
				select: { id: true },
			})
			if (existingType) {
				phoneTypeId = existingType.id
			} else {
				const created = await prisma.phoneType.create({
					data: {
						id: generateId('phoneType'),
						type: trimmed,
						key: {
							create: {
								key: slug(trimmed),
								text: trimmed,
								namespace: { connect: { name: 'phone-type' } },
							},
						},
					},
					select: { id: true },
				})
				phoneTypeId = created.id
			}
		}

		// A type whose `descriptionRequired` flag is set (e.g. Hotline/Helpline) can't be saved without a
		// description - checked here (not in the Zod schema) since it needs a DB lookup against whichever
		// type just got resolved above.
		if (phoneTypeId) {
			const resolvedType = await prisma.phoneType.findUnique({
				where: { id: phoneTypeId },
				select: { descriptionRequired: true, descriptionGuidance: true },
			})
			if (resolvedType?.descriptionRequired && !desc) {
				throw new TRPCError({
					code: 'BAD_REQUEST',
					message: resolvedType.descriptionGuidance ?? 'A description is required for this phone type.',
				})
			}
		}

		const generateDescription = (): GeneratedDescription | undefined => {
			if (!desc || !orgId) {
				return undefined
			}
			if (isCreate) {
				const nestedDesc = generateNestedFreeText({
					orgId,
					text: desc,
					type: 'phoneDesc',
					itemId: id,
				})
				const crowdinArgs = {
					key: nestedDesc.create.tsKey.create.key,
					text: nestedDesc.create.tsKey.create.text,
				}
				return {
					crowdinArgs,
					prisma: Prisma.validator<Prisma.FreeTextCreateNestedOneWithoutOrgWebsiteInput>()(nestedDesc),
				}
			} else {
				const nestedDesc = generateNestedFreeTextUpsert({
					orgId,
					text: desc,
					type: 'phoneDesc',
					itemId: id,
				})
				const crowdinArgs = {
					key: nestedDesc.upsert.create.tsKey.create.key,
					text: nestedDesc.upsert.create.tsKey.create.text,
				}
				return {
					crowdinArgs,
					prisma: Prisma.validator<Prisma.FreeTextUpdateOneWithoutOrgPhoneNestedInput>()(nestedDesc),
				}
			}
		}
		const description = generateDescription()

		// Crowdin sync (a network call to a third party) must not happen inside the DB transaction below -
		// Prisma's interactive transactions have a ~5s timeout, and holding it open across an external API
		// call risks "Transaction already closed" once Crowdin is slow to respond.
		if (description && orgId) {
			const { slug } = await prisma.organization.findUniqueOrThrow({
				where: { id: orgId },
				select: { slug: true },
			})
			const existing = isCreate
				? null
				: await prisma.orgPhone.findUnique({
						where: { id },
						select: { description: { select: { tsKey: { select: { text: true, crowdinId: true } } } } },
					})
			const crowdinId = await syncDatabaseStringIfChanged({
				key: description.crowdinArgs.key,
				newText: description.crowdinArgs.text,
				previousText: existing?.description?.tsKey.text,
				previousCrowdinId: existing?.description?.tsKey.crowdinId,
				context: buildContextUrl(slug),
			})
			if (description.prisma.create?.tsKey?.create && crowdinId) {
				description.prisma.create.tsKey.create.crowdinId = crowdinId
			}
		}

		const result = await prisma.$transaction(async (tx) => {
			// operation:'create' must always create, never fall through to the update branch below just
			// because a required field is absent, and a phone must always belong to an organization, never
			// end up orphaned - so these are checked (and thrown on) up front rather than leaving it to
			// connectOneRequired's/createOneRequired's own invariants deep inside the `data` object below.
			// `input` was destructured into loose variables above `isCreateData`'s check, so TS still sees
			// `string | undefined` for both regardless of `isCreate` - these guards are what let it narrow
			// `countryId`/`orgId` to `string` below without a forbidden non-null assertion.
			if (isCreate) {
				if (!countryId) {
					throw new Error('countryId is required to create a phone')
				}
				if (!orgId) {
					throw new Error('orgId is required to create a phone')
				}
				return await tx.orgPhone.create({
					data: {
						id,
						...data,
						// Added from a location's page: it belongs to that location, so mark it location-only - the
						// same thing orgEmail/orgWebsite/orgSocialMedia do for items created from a location.
						...(orgLocationId ? { locationOnly: true } : {}),
						description: description?.prisma,
						country: connectOneRequired(countryId, 'id'),
						phoneType: connectOne(phoneTypeId, 'id'),
						organization: createOneRequired(orgId, 'organizationId'),
						locations: createOne(orgLocationId, 'orgLocationId'),
					},
				})
			}
			// A description sent as empty means "remove it". It used to be skipped (only a non-empty one was
			// ever written), so a cleared description came back on the next load. Only deleted when one
			// exists - a nested delete of a missing record throws.
			const clearDescription =
				(desc === null || desc === '') &&
				Boolean(
					(await tx.orgPhone.findUnique({ where: { id }, select: { descriptionId: true } }))?.descriptionId
				)
			return await tx.orgPhone.update({
				where: { id },
				data: {
					...data,
					country: connectOne(countryId, 'id'),
					phoneType: connectOrDisconnectId(phoneTypeId),
					description: clearDescription ? { delete: true } : description?.prisma,
				},
			})
		})
		return result
	} catch (error) {
		return handleError(error)
	}
}
export default upsert
type CrowdinData = {
	key: string
	text: string
}

type GeneratedDescription = {
	crowdinArgs: CrowdinData
	prisma:
		Prisma.FreeTextCreateNestedOneWithoutOrgPhoneInput | Prisma.FreeTextUpdateOneWithoutOrgPhoneNestedInput
}
