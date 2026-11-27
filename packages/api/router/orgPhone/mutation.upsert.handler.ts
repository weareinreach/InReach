import { TRPCError } from '@trpc/server'

import { buildContextUrl, removeSingleKey, syncDatabaseStringIfChanged } from '@weareinreach/crowdin/api'
import { generateFreeText, generateId, getAuditedClient, type Prisma } from '@weareinreach/db'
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

/** `FreeText`/`TranslationKey`'s fixed namespace for every org-data-backed description. */
const DESC_NS = 'org-data'

const upsert = async ({ ctx, input }: TRPCHandlerParams<TUpsertSchema, 'protected'>) => {
	try {
		const prisma = getAuditedClient(ctx.actorId)
		const {
			operation,
			id: passedId,
			countryId,
			description: desc,
			orgId,
			phoneTypeId,
			orgLocationId,
			...data
		} = input

		const isCreateData = (op: 'create' | 'update', inputData: typeof data): inputData is CreateData =>
			op === 'create'
		const isCreate = isCreateData(operation, data)
		const id = passedId ?? generateId('orgPhone')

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

		const current = isCreate
			? null
			: await prisma.orgPhone.findUnique({ where: { id }, select: { descriptionId: true, deleted: true } })
		const currentDescriptionId = current?.descriptionId ?? null

		// A deleted<->restored transition this save, if any - `undefined` means `deleted` wasn't touched, or
		// this is a create (nothing to transition from). Drives the deactivate/reactivate step below, which is
		// deliberately independent of whatever `desc` is doing this same save - see its own comment.
		const deletedTransitionTo =
			!isCreate && current && typeof data.deleted === 'boolean' && data.deleted !== current.deleted
				? data.deleted
				: undefined

		// Each phone owns at most one private FreeText description (1:1 - `OrgPhone.descriptionId` is unique),
		// written to its own deterministic, stable key (`orgId.itemId.description`) regardless of which
		// specific FreeText row currently embodies it. No sharing/dedup across phones - see docs/Crowdin/README.md.
		let descriptionWrite: Prisma.FreeTextUpdateOneWithoutOrgPhoneNestedInput | undefined
		let crowdinSync: { key: string; text: string } | undefined
		// This phone's own description it's clearing - `ns`/`key` identify its TranslationKey row, `crowdinId`
		// is what to remove from Crowdin after commit. Deleting the TranslationKey (not the FreeText) is what
		// actually cleans this up: `FreeText.tsKey` is `onDelete: Cascade` *from* TranslationKey, so deleting the
		// TranslationKey row cascades to delete the FreeText row too - deleting FreeText directly, the other way
		// around, leaves the TranslationKey (and its now-stale crowdinId) behind as an orphan: a later write
		// under that same deterministic key would find the stale crowdinId and try to *update* a Crowdin string
		// that `removeSingleKey` already deleted, instead of creating a fresh one.
		let clearedTranslationKey: { ns: string; key: string; crowdinId: number | null } | undefined

		if (desc === null || desc === '') {
			// A description sent as empty means "remove it" - only meaningful on an update that currently has
			// one; skipped (only a non-empty one was ever written) would let a cleared description come back on
			// the next load.
			if (!isCreate && currentDescriptionId) {
				const old = await prisma.freeText.findUnique({
					where: { id: currentDescriptionId },
					select: { tsKey: { select: { ns: true, key: true, crowdinId: true } } },
				})
				clearedTranslationKey = old?.tsKey
				// Disconnect here - deleting the TranslationKey (cascading to its FreeText row) below needs the
				// FK already cleared.
				descriptionWrite = { disconnect: true }
			}
		} else if (desc && orgId) {
			const { translationKey } = generateFreeText({ orgId, text: desc, type: 'phoneDesc', itemId: id })
			crowdinSync = { key: translationKey.key, text: translationKey.text }

			// `create` on a fresh phone, `upsert` on an existing one - both only ever `connect` to the
			// (about-to-be-upserted) TranslationKey under this phone's own key rather than writing text inline.
			descriptionWrite = isCreate
				? {
						create: {
							id: generateId('freeText'),
							tsKey: { connect: { ns_key: { ns: DESC_NS, key: translationKey.key } } },
						},
					}
				: {
						upsert: {
							create: {
								id: generateId('freeText'),
								tsKey: { connect: { ns_key: { ns: DESC_NS, key: translationKey.key } } },
							},
							update: {},
						},
					}
		}

		// Crowdin sync (a network call to a third party) must not happen inside the DB transaction below -
		// Prisma's interactive transactions have a ~5s timeout, and holding it open across an external API
		// call risks "Transaction already closed" once Crowdin is slow to respond. Only needed when this phone
		// is writing its own (new or changed) text - clearing has nothing new to push.
		let crowdinId: number | undefined
		if (crowdinSync && orgId) {
			const { slug } = await prisma.organization.findUniqueOrThrow({
				where: { id: orgId },
				select: { slug: true },
			})
			const ownKeyExisting = await prisma.translationKey.findUnique({
				where: { ns_key: { ns: DESC_NS, key: crowdinSync.key } },
				select: { text: true, crowdinId: true },
			})
			crowdinId = await syncDatabaseStringIfChanged({
				key: crowdinSync.key,
				newText: crowdinSync.text,
				previousText: ownKeyExisting?.text,
				previousCrowdinId: ownKeyExisting?.crowdinId,
				context: buildContextUrl(slug),
			})
		}

		const result = await prisma.$transaction(async (tx) => {
			// `crowdinSync` set means `descriptionWrite` is one of the two "write own text" shapes above, both
			// of which `connect` to this phone's own key rather than writing text inline - upsert the
			// TranslationKey row itself here, so the FreeText `connect` is guaranteed to find something. This
			// handler always cleans up its own orphans now (see `clearedTranslationKey` above), but an `upsert`
			// (not a bare `create`) is still cheap insurance against a pre-existing orphan under this phone's
			// key left behind by something outside this handler - e.g. the Bucket 1/2 data migration's direct
			// SQL deletes, which predate this cleanup and never ran it.
			if (crowdinSync) {
				await tx.translationKey.upsert({
					where: { ns_key: { ns: DESC_NS, key: crowdinSync.key } },
					create: { ns: DESC_NS, key: crowdinSync.key, text: crowdinSync.text, crowdinId },
					update: { text: crowdinSync.text, ...(crowdinId ? { crowdinId } : {}) },
				})
			}

			if (isCreate) {
				// operation:'create' must always create, never fall through to the update branch below just
				// because a required field is absent, and a phone must always belong to an organization, never
				// end up orphaned - so these are checked (and thrown on) up front rather than leaving it to
				// connectOneRequired's/createOneRequired's own invariants deep inside the `data` object below.
				// `input` was destructured into loose variables above `isCreateData`'s check, so TS still sees
				// `string | undefined` for both regardless of `isCreate` - these guards are what let it narrow
				// `countryId`/`orgId` to `string` below without a forbidden non-null assertion.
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
						// Added from a location's page: it belongs to that location, so mark it location-only -
						// the same thing orgEmail/orgWebsite/orgSocialMedia do for items created from a location.
						...(orgLocationId ? { locationOnly: true } : {}),
						description: descriptionWrite as Prisma.FreeTextCreateNestedOneWithoutOrgPhoneInput | undefined,
						country: connectOneRequired(countryId, 'id'),
						phoneType: connectOne(phoneTypeId, 'id'),
						organization: createOneRequired(orgId, 'organizationId'),
						locations: createOne(orgLocationId, 'orgLocationId'),
					},
				})
			}

			const updated = await tx.orgPhone.update({
				where: { id },
				data: {
					...data,
					country: connectOne(countryId, 'id'),
					phoneType: connectOrDisconnectId(phoneTypeId),
					description: descriptionWrite,
				},
			})

			// This phone's own description it just cleared - the `orgPhone.update` above already disconnected
			// its FK, so nothing references this TranslationKey any more. Deleting it cascades to delete its
			// FreeText row too - see the comment on `clearedTranslationKey` above for why this, not an explicit
			// `freeText.delete`, is what belongs here.
			if (clearedTranslationKey) {
				await tx.translationKey.delete({
					where: { ns_key: { ns: clearedTranslationKey.ns, key: clearedTranslationKey.key } },
				})
			}

			// A deleted<->restored transition this save - deliberately separate from the write/clear logic
			// above, and keyed off `updated.descriptionId` (this phone's FINAL description after whatever else
			// this save just did to it), not `currentDescriptionId`. Deactivating (not deleting) keeps restore
			// lossless: nothing to recreate, just flip `active` back. No owner-counting needed - a phone's
			// description is never shared with another phone.
			if (deletedTransitionTo !== undefined && updated.descriptionId) {
				const desc = await tx.freeText.findUnique({
					where: { id: updated.descriptionId },
					select: { ns: true, key: true },
				})
				if (desc) {
					await tx.translationKey.update({
						where: { ns_key: { ns: desc.ns, key: desc.key } },
						data: { active: !deletedTransitionTo },
					})
				}
			}

			return updated
		})

		// Best-effort, after the transaction has durably committed - a Crowdin failure here must not be
		// reported as the phone save itself having failed, since it didn't.
		if (clearedTranslationKey?.crowdinId) {
			try {
				await removeSingleKey({ crowdinId: clearedTranslationKey.crowdinId, isDatabaseString: true })
			} catch (error) {
				console.error('Failed to remove orphaned Crowdin string', clearedTranslationKey.crowdinId, error)
			}
		}

		return result
	} catch (error) {
		return handleError(error)
	}
}
export default upsert
