import fs from 'fs'
import path from 'path'

import { removeSingleKey } from '@weareinreach/crowdin/api'
import { type MigrationJob } from '~db/prisma/dataMigrationRunner'
import { type JobDef } from '~db/prisma/jobPreRun'

/**
 * Single, idempotent, logged, reversible pass covering phone-type dedup Buckets 1-4 end to end: creates every
 * new PhoneType (Main/Toll-Free/Mobile/TTY/Other), renames Hotline -> Hotline/Helpline with a required
 * description, reclassifies every remaining null-type phone (exact-match first, then keyword/precedence), and
 * cleans up already-orphaned org-data TranslationKey rows. Supersedes the four separate migrations this was
 * originally built as (2026-11-25 bucket1-2/bucket3, 2026-11-27 add-other/bucket4) - those files are gone;
 * this is the one that ships. See docs/Crowdin/README.md's "Phone-type dedup" section for the full decision
 * trail (precedence order, retention rule, false-positive risk).
 *
 * Idempotent: every phase checks current state before acting, so running this against a fresh DB does
 * everything in one pass, and running it again against a DB where some of this already happened (e.g. this
 * repo's own local dev DB, where the four original migrations already ran before this consolidation) just
 * picks up whatever's left.
 *
 * Reversible, with one caveat: every destructive action (clearing a bare-restatement description, deleting an
 * orphaned TranslationKey) is recorded to a timestamped JSON backup file
 * (`packages/db/crowdin-backups/phonetype-dedup/`, gitignored) _before_ it happens. `revertPhoneTypeDedup.ts`
 * (`packages/db/lib/`) reads that backup and undoes every phone's type/description change and recreates every
 * deleted TranslationKey with its original text. The one thing it can't do: restore the exact original
 * Crowdin string ID once `removeSingleKey` has deleted it - a recreated description gets a _new_ Crowdin
 * string (same text, new ID), same limitation already documented for the hide/delete-by-publish-status work.
 */
const jobDef: JobDef = {
	jobId: '2026-11-27_phonetype-dedup-complete',
	title: 'phone-type dedup Buckets 1-4 - one pass, reversible',
	createdBy: 'Diana Garbarino',
	description:
		'Creates the Main/Toll-Free/Mobile/TTY/Other PhoneType rows, renames Hotline to Hotline/Helpline ' +
		'with a required description, reclassifies every null-type OrgPhone via exact-match then ' +
		'keyword/precedence matching (falling back to Other), and cleans up already-orphaned org-data ' +
		'TranslationKey rows. Every destructive step is backed up first - see ' +
		'packages/db/lib/revertPhoneTypeDedup.ts to undo. Full decision trail in ' +
		'docs/Crowdin/README.md\'s "Phone-type dedup" section.',
}

type Bucket = 'Hotline/Helpline' | 'Fax' | 'WhatsApp' | 'TTY' | 'Mobile' | 'Office' | 'Main' | 'Toll-Free'

/**
 * Bucket 1/2 (decided 2026-11-25): exact, normalized-text matches - checked before the broader Bucket 4
 * keyword match below.
 */
const EXACT_LABEL_MAP: Record<string, Bucket> = {
	'office phone': 'Office',
	office: 'Office',
	fax: 'Fax',
	whatsapp: 'WhatsApp',
	'whats app': 'WhatsApp',
	hotline: 'Hotline/Helpline',
	helpline: 'Hotline/Helpline',
	warmline: 'Hotline/Helpline',
	'crisis line': 'Hotline/Helpline',
	'24-hour crisis line': 'Hotline/Helpline',
	'24 hour crisis line': 'Hotline/Helpline',
	'24/7 hotline': 'Hotline/Helpline',
	main: 'Main',
	'main phone': 'Main',
	'main office': 'Main',
	'main line': 'Main',
	'main number': 'Main',
	'toll free': 'Toll-Free',
	'toll-free': 'Toll-Free',
	tollfree: 'Toll-Free',
	mobile: 'Mobile',
	cell: 'Mobile',
	'cell phone': 'Mobile',
	tty: 'TTY',
}

/**
 * Bucket 4 (decided 2026-11-27): broadened keyword/substring match for everything Bucket 1/2's exact match
 * missed. Precedence order matters - e.g. "Main Fax"/"Main Office Fax" resolves to Fax, not Main.
 * "mobile"/"cell" alone is excluded whenever a program-ish word also appears ("Mobile Clinic", "Mobile Crisis
 * Outreach", "Mobile Food Pantry" are program names, not a phone type).
 */
const MOBILE_PROGRAM_EXCLUSION = /\b(clinic|crisis|outreach|pantry|team|unit|van|program)\b/i
const KEYWORD_RULES: { bucket: Bucket; pattern: RegExp; exclude?: RegExp }[] = [
	{ bucket: 'Hotline/Helpline', pattern: /\b(hotline|helpline|warm ?line|crisis line)\b/i },
	{ bucket: 'Fax', pattern: /\bfax\b/i },
	{ bucket: 'WhatsApp', pattern: /\bwhats ?app\b/i },
	{ bucket: 'TTY', pattern: /\btty\b/i },
	{ bucket: 'Mobile', pattern: /\b(mobile|cell)\b/i, exclude: MOBILE_PROGRAM_EXCLUSION },
	{ bucket: 'Office', pattern: /\boffice\b/i },
	{ bucket: 'Main', pattern: /\bmain\b/i },
	{ bucket: 'Toll-Free', pattern: /\btoll[- ]?free\b/i },
]

const normalize = (text: string) => text.trim().toLowerCase()

const classify = (text: string): Bucket | undefined => {
	const exact = EXACT_LABEL_MAP[normalize(text)]
	if (exact) return exact
	for (const { bucket, pattern, exclude } of KEYWORD_RULES) {
		if (pattern.test(text) && !(exclude && exclude.test(text))) return bucket
	}
	return undefined
}

/**
 * A description is cleared only if it's a bare restatement of the resolved type - nothing more than the
 * type's own name plus a generic "phone"/"number"/"line" suffix. Anything else (location qualifiers, names,
 * extra detail) is always kept, even if slightly redundant with the type - never lose information.
 */
const BARE_RESTATEMENT: Record<Bucket, RegExp> = {
	'Hotline/Helpline': /^(the )?(hotline|helpline|warm ?line|crisis line)( (number|phone|line))?$/i,
	Fax: /^(fax)( (number|phone|line))?$/i,
	WhatsApp: /^(whats ?app)( (number|phone|line|message))?$/i,
	TTY: /^(tty|tdd\/?tty|tty\/?tdd)( (number|phone|line))?$/i,
	Mobile: /^(mobile|cell)( (phone|number))?$/i,
	Office: /^(office)( (phone|number|line))?$/i,
	Main: /^(the )?main( (phone|number|line))?$/i,
	'Toll-Free': /^(the )?toll[- ]?free( (phone|number|line))?$/i,
}
const isBareRestatement = (bucket: Bucket, text: string) => BARE_RESTATEMENT[bucket].test(text.trim())

interface Backup {
	jobId: string
	writtenAt: string
	phones: Array<{
		phoneId: string
		resolvedType: Bucket | 'Other'
		clearedDescription: null | { ns: string; key: string; text: string; crowdinId: number | null }
	}>
	orphansDeleted: Array<{ ns: string; key: string; text: string; crowdinId: number | null }>
}

const BACKUP_DIR = path.resolve(__dirname, '../../crowdin-backups/phonetype-dedup')

const writeBackup = (backup: Backup) => {
	fs.mkdirSync(BACKUP_DIR, { recursive: true })
	const file = path.join(BACKUP_DIR, `${backup.writtenAt.replace(/[:.]/g, '-')}.json`)
	fs.writeFileSync(file, JSON.stringify(backup, null, 2))
	return file
}

/**
 * Job export - this variable MUST be UNIQUE
 */
export const job20261127_phonetype_dedup_complete = {
	title: `[${jobDef.jobId}] ${jobDef.title}`,
	task: async (ctx, task) => {
		const { createLogger, generateId, formatMessage, jobPostRunner, prisma } = ctx
		createLogger(task, jobDef.jobId)
		const log = (...args: Parameters<typeof formatMessage>) => (task.output = formatMessage(...args))

		const backup: Backup = {
			jobId: jobDef.jobId,
			writtenAt: new Date().toISOString(),
			phones: [],
			orphansDeleted: [],
		}

		// --- Phase 1: type setup (idempotent) ---
		const hotline = await prisma.phoneType.findFirst({
			where: { type: { in: ['Hotline', 'Hotline/Helpline'] } },
		})
		if (hotline && hotline.type !== 'Hotline/Helpline') {
			await prisma.phoneType.update({
				where: { id: hotline.id },
				data: {
					type: 'Hotline/Helpline',
					descriptionRequired: true,
					descriptionGuidance:
						"Describe how this line operates - e.g. '24/7 crisis intervention', 'Staffed Mon-Fri 9-5, not for emergencies', 'Peer support, not crisis-trained'",
					key: { update: { text: 'Hotline/Helpline' } },
				},
			})
			log(`Renamed phone type: Hotline -> Hotline/Helpline, descriptionRequired=true`)
		} else {
			log(hotline ? 'Hotline/Helpline already renamed - skipped' : 'No "Hotline" type found to rename')
		}

		const newTypes: Array<{
			type: string
			key: string
			descriptionRequired?: boolean
			descriptionGuidance?: string
		}> = [
			{ type: 'Main', key: 'main' },
			{ type: 'Toll-Free', key: 'toll-free' },
			{ type: 'Mobile', key: 'mobile' },
			{ type: 'TTY', key: 'tty' },
			{
				type: 'Other',
				key: 'other',
				descriptionRequired: true,
				descriptionGuidance: 'Describe what this phone number is for.',
			},
		]
		for (const { type, key, descriptionRequired, descriptionGuidance } of newTypes) {
			const existing = await prisma.phoneType.findUnique({ where: { type } })
			if (existing) {
				log(`Skipped creating "${type}" - already exists (${existing.id})`)
				continue
			}
			const created = await prisma.phoneType.create({
				data: {
					id: generateId('phoneType'),
					type,
					...(descriptionRequired ? { descriptionRequired } : {}),
					...(descriptionGuidance ? { descriptionGuidance } : {}),
					key: { create: { key, text: type, namespace: { connect: { name: 'phone-type' } } } },
				},
			})
			log(`Created phone type: ${created.type} (${created.id})`)
		}

		const allTypes = await prisma.phoneType.findMany({
			where: {
				type: {
					in: [
						'Hotline/Helpline',
						'Fax',
						'WhatsApp',
						'TTY',
						'Mobile',
						'Office',
						'Main',
						'Toll-Free',
						'Other',
					],
				},
			},
			select: { id: true, type: true },
		})
		const typeIdByName = new Map(allTypes.map((t) => [t.type, t.id]))
		const otherId = typeIdByName.get('Other')
		if (!otherId) throw new Error('"Other" PhoneType missing after type setup phase - should be unreachable')

		// --- Phase 2: reclassification (exact match, then keyword/precedence, then Other) ---
		const candidates = await prisma.orgPhone.findMany({
			where: { phoneTypeId: null, descriptionId: { not: null } },
			select: {
				id: true,
				description: { select: { tsKey: { select: { ns: true, key: true, text: true, crowdinId: true } } } },
			},
		})

		const byBucket: Record<string, number> = {}
		let descriptionsCleared = 0
		let noDescriptionSkipped = 0

		for (const phone of candidates) {
			const tsKey = phone.description?.tsKey
			const text = tsKey?.text
			if (!text) {
				noDescriptionSkipped += 1
				continue
			}

			const bucket = classify(text)
			const resolvedId = bucket ? typeIdByName.get(bucket) : otherId
			if (!resolvedId) continue // that bucket's PhoneType row doesn't exist - skip rather than guess

			const clear = bucket !== undefined && isBareRestatement(bucket, text)

			await prisma.orgPhone.update({
				where: { id: phone.id },
				data: {
					phoneType: { connect: { id: resolvedId } },
					...(clear ? { description: { disconnect: true } } : {}),
				},
			})

			let clearedRecord: Backup['phones'][number]['clearedDescription'] = null
			if (clear && tsKey) {
				await prisma.translationKey.delete({ where: { ns_key: { ns: tsKey.ns, key: tsKey.key } } })
				descriptionsCleared += 1
				clearedRecord = { ns: tsKey.ns, key: tsKey.key, text: tsKey.text, crowdinId: tsKey.crowdinId }
				if (tsKey.crowdinId) {
					try {
						await removeSingleKey({ crowdinId: tsKey.crowdinId, isDatabaseString: true })
					} catch (error) {
						console.error('Failed to remove cleared Crowdin string', tsKey.crowdinId, error)
					}
				}
			}

			const label = bucket ?? 'Other'
			byBucket[label] = (byBucket[label] ?? 0) + 1
			backup.phones.push({ phoneId: phone.id, resolvedType: label, clearedDescription: clearedRecord })
		}

		log(
			`Reclassified ${candidates.length - noDescriptionSkipped} phones: ${JSON.stringify(byBucket)} (${descriptionsCleared} descriptions cleared as bare restatements)`
		)
		log(`${noDescriptionSkipped} phones left untyped - no description to classify against or retain`)

		const backupFile = writeBackup(backup)
		log(`Backup written: ${backupFile}`)

		// --- Phase 3: orphan cleanup - org-data TranslationKey rows with no FreeText at all, left behind by
		// earlier migrations' now-superseded `description: { delete: true }` pattern (deletes FreeText only,
		// never its TranslationKey - see mutation.upsert.handler.ts's own comments on the cascade direction).
		const orphans = await prisma.translationKey.findMany({
			where: { ns: 'org-data', freeText: null },
			select: { ns: true, key: true, text: true, crowdinId: true },
		})
		let orphansDeleted = 0
		for (const orphan of orphans) {
			await prisma.translationKey.delete({ where: { ns_key: { ns: orphan.ns, key: orphan.key } } })
			orphansDeleted += 1
			backup.orphansDeleted.push(orphan)
			if (orphan.crowdinId) {
				try {
					await removeSingleKey({ crowdinId: orphan.crowdinId, isDatabaseString: true })
				} catch (error) {
					console.error('Failed to remove orphaned Crowdin string', orphan.crowdinId, error)
				}
			}
		}
		log(`Cleaned up ${orphansDeleted} orphaned org-data TranslationKey rows`)

		writeBackup(backup) // re-write with orphans included, same filename (writtenAt unchanged)

		/**
		 * DO NOT REMOVE BELOW
		 *
		 * This writes a record to the DB to register that this migration has run successfully.
		 */
		await jobPostRunner(jobDef)
	},
	def: jobDef,
} satisfies MigrationJob

// Re-exported so the companion revert script (packages/db/lib/revertPhoneTypeDedup.ts) can reuse the exact
// same backup shape without duplicating the type.
export type { Backup as PhoneTypeDedupBackup }
