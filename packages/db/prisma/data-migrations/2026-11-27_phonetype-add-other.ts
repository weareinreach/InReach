import { type MigrationJob } from '~db/prisma/dataMigrationRunner'
import { type JobDef } from '~db/prisma/jobPreRun'

/** Define the job metadata here. */
const jobDef: JobDef = {
	jobId: '2026-11-27_phonetype-add-other',
	title: 'add Other phone type, require a description',
	createdBy: 'Diana Garbarino',
	/** Optional: Longer description for the job */
	description: undefined,
}
/**
 * Job export - this variable MUST be UNIQUE
 */
export const job20261127_phonetype_add_other = {
	title: `[${jobDef.jobId}] ${jobDef.title}`,
	task: async (ctx, task) => {
		const { createLogger, generateId, formatMessage, jobPostRunner, prisma } = ctx
		/** Create logging instance */
		createLogger(task, jobDef.jobId)
		const log = (...args: Parameters<typeof formatMessage>) => (task.output = formatMessage(...args))

		const existing = await prisma.phoneType.findUnique({ where: { type: 'Other' } })
		if (existing) {
			log(`Skipped creating "Other" - already exists (${existing.id})`)
		} else {
			const created = await prisma.phoneType.create({
				data: {
					id: generateId('phoneType'),
					type: 'Other',
					descriptionRequired: true,
					descriptionGuidance: 'Describe what this phone number is for.',
					key: {
						create: {
							key: 'other',
							text: 'Other',
							namespace: { connect: { name: 'phone-type' } },
						},
					},
				},
			})
			log(
				`Created phone type: ${created.type} (${created.id}), descriptionRequired=${created.descriptionRequired}`
			)
		}

		/**
		 * DO NOT REMOVE BELOW
		 *
		 * This writes a record to the DB to register that this migration has run successfully.
		 */
		await jobPostRunner(jobDef)
	},
	def: jobDef,
} satisfies MigrationJob
