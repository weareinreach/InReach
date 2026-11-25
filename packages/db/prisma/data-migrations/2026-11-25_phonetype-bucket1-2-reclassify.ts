import { type MigrationJob } from '~db/prisma/dataMigrationRunner'
import { type JobDef } from '~db/prisma/jobPreRun'

/** Define the job metadata here. */
const jobDef: JobDef = {
	jobId: '2026-11-25_phonetype-bucket1-2-reclassify',
	title: 'add Main/Toll-Free/Mobile/TTY phone types, reclassify matching free-text descriptions',
	createdBy: 'Diana Garbarino',
	/** Optional: Longer description for the job */
	description: undefined,
}

/**
 * Stable id of the existing Hotline/Helpline type (renamed in place by the Bucket 3 migration) - referenced
 * by id rather than by its `type` string so this migration doesn't depend on run-order against that one.
 */
const HOTLINE_HELPLINE_ID = 'phtp_01GYSVX0NT6MJ2XSGTSFR50602'

const normalize = (text: string) => text.trim().toLowerCase()

/**
 * Bucket 1: reclassify onto already-existing types. Bucket 2's four new types are created by this job, then
 * reclassified in the same pass.
 */
const LABEL_MAP: Record<string, { typeName?: string; typeId?: string }> = {
	'office phone': { typeName: 'Office' },
	office: { typeName: 'Office' },
	fax: { typeName: 'Fax' },
	whatsapp: { typeName: 'WhatsApp' },
	'whats app': { typeName: 'WhatsApp' },
	hotline: { typeId: HOTLINE_HELPLINE_ID },
	helpline: { typeId: HOTLINE_HELPLINE_ID },
	warmline: { typeId: HOTLINE_HELPLINE_ID },
	'crisis line': { typeId: HOTLINE_HELPLINE_ID },
	'24-hour crisis line': { typeId: HOTLINE_HELPLINE_ID },
	'24 hour crisis line': { typeId: HOTLINE_HELPLINE_ID },
	'24/7 hotline': { typeId: HOTLINE_HELPLINE_ID },
	main: { typeName: 'Main' },
	'main phone': { typeName: 'Main' },
	'main office': { typeName: 'Main' },
	'main line': { typeName: 'Main' },
	'main number': { typeName: 'Main' },
	'toll free': { typeName: 'Toll-Free' },
	'toll-free': { typeName: 'Toll-Free' },
	tollfree: { typeName: 'Toll-Free' },
	mobile: { typeName: 'Mobile' },
	cell: { typeName: 'Mobile' },
	'cell phone': { typeName: 'Mobile' },
	tty: { typeName: 'TTY' },
}

/**
 * Job export - this variable MUST be UNIQUE
 */
export const job20261125_phonetype_bucket1_2_reclassify = {
	title: `[${jobDef.jobId}] ${jobDef.title}`,
	task: async (ctx, task) => {
		const { createLogger, generateId, formatMessage, jobPostRunner, prisma } = ctx
		/** Create logging instance */
		createLogger(task, jobDef.jobId)
		const log = (...args: Parameters<typeof formatMessage>) => (task.output = formatMessage(...args))

		// Bucket 2: create the four new types.
		const newTypes: Array<{ type: string; key: string }> = [
			{ type: 'Main', key: 'main' },
			{ type: 'Toll-Free', key: 'toll-free' },
			{ type: 'Mobile', key: 'mobile' },
			{ type: 'TTY', key: 'tty' },
		]
		for (const { type, key } of newTypes) {
			const existing = await prisma.phoneType.findUnique({ where: { type } })
			if (existing) {
				log(`Skipped creating "${type}" - already exists (${existing.id})`)
				continue
			}
			const created = await prisma.phoneType.create({
				data: {
					id: generateId('phoneType'),
					type,
					key: {
						create: {
							key,
							text: type,
							namespace: { connect: { name: 'phone-type' } },
						},
					},
				},
			})
			log(`Created phone type: ${created.type} (${created.id})`)
		}

		// Bucket 1 + 2 reclassification pass.
		const candidates = await prisma.orgPhone.findMany({
			where: { phoneTypeId: null, descriptionId: { not: null } },
			select: {
				id: true,
				descriptionId: true,
				description: { select: { tsKey: { select: { text: true, crowdinId: true } } } },
			},
		})
		log(`Scanning ${candidates.length} untyped phones with a free-text description`)

		let reclassified = 0
		const crowdinIdsToCleanUp: number[] = []
		const byBucket: Record<string, number> = {}

		for (const phone of candidates) {
			const text = phone.description?.tsKey.text
			if (!text) continue
			const match = LABEL_MAP[normalize(text)]
			if (!match) continue

			const typeWhere = match.typeId ? { id: match.typeId } : { type: match.typeName as string }
			const phoneType = await prisma.phoneType.findUniqueOrThrow({ where: typeWhere })

			await prisma.orgPhone.update({
				where: { id: phone.id },
				data: {
					phoneType: { connect: { id: phoneType.id } },
					description: { delete: true },
				},
			})

			reclassified += 1
			byBucket[phoneType.type] = (byBucket[phoneType.type] ?? 0) + 1
			if (phone.description?.tsKey.crowdinId) {
				crowdinIdsToCleanUp.push(phone.description.tsKey.crowdinId)
			}
		}

		log(`Reclassified ${reclassified} phones: ${JSON.stringify(byBucket)}`)
		log(
			`${crowdinIdsToCleanUp.length} Crowdin string IDs still need manual deletion (not called automatically from this migration - see docs/Crowdin/README.md): ${JSON.stringify(crowdinIdsToCleanUp)}`
		)

		/**
		 * DO NOT REMOVE BELOW
		 *
		 * This writes a record to the DB to register that this migration has run successfully.
		 */
		await jobPostRunner(jobDef)
	},
	def: jobDef,
} satisfies MigrationJob
