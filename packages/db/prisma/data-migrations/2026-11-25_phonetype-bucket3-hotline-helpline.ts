import { type MigrationJob } from '~db/prisma/dataMigrationRunner'
import { type JobDef } from '~db/prisma/jobPreRun'

/** Define the job metadata here. */
const jobDef: JobDef = {
	jobId: '2026-11-25_phonetype-bucket3-hotline-helpline',
	title: 'combine Hotline/Helpline phone type, require a description',
	createdBy: 'Diana Garbarino',
	/** Optional: Longer description for the job */
	description: undefined,
}
/**
 * Job export - this variable MUST be UNIQUE
 */
export const job20261125_phonetype_bucket3_hotline_helpline = {
	title: `[${jobDef.jobId}] ${jobDef.title}`,
	task: async (ctx, task) => {
		const { createLogger, formatMessage, jobPostRunner, prisma } = ctx
		/** Create logging instance */
		createLogger(task, jobDef.jobId)
		const log = (...args: Parameters<typeof formatMessage>) => (task.output = formatMessage(...args))

		const updated = await prisma.phoneType.update({
			where: { type: 'Hotline' },
			data: {
				type: 'Hotline/Helpline',
				descriptionRequired: true,
				descriptionGuidance:
					"Describe how this line operates - e.g. '24/7 crisis intervention', 'Staffed Mon-Fri 9-5, not for emergencies', 'Peer support, not crisis-trained'",
				key: {
					update: {
						text: 'Hotline/Helpline',
					},
				},
			},
		})
		log(
			`Renamed phone type: ${updated.type} (${updated.id}), descriptionRequired=${updated.descriptionRequired}`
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
