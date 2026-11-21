import { type MigrationJob } from '~db/prisma/dataMigrationRunner'
import { type JobDef } from '~db/prisma/jobPreRun'

/** Define the job metadata here. */
const jobDef: JobDef = {
	jobId: '2026-11-21_new-childcare-service-tag',
	title: 'add childcare service tag',
	createdBy: 'Diana Garbarino',
	/** Optional: Longer description for the job */
	description: undefined,
}
/**
 * Job export - this variable MUST be UNIQUE
 */
export const job20261121_new_childcare_service_tag = {
	title: `[${jobDef.jobId}] ${jobDef.title}`,
	task: async (ctx, task) => {
		const { createLogger, generateId, formatMessage, jobPostRunner, prisma } = ctx
		/** Create logging instance */
		createLogger(task, jobDef.jobId)
		const log = (...args: Parameters<typeof formatMessage>) => (task.output = formatMessage(...args))

		const childcare = await prisma.serviceTag.create({
			data: {
				id: generateId('serviceTag'),
				name: 'Childcare',
				active: true,
				categories: {
					create: { active: true, category: { connect: { category: 'Education and Employment' } } },
				},
				primaryCategory: { connect: { category: 'Education and Employment' } },
				key: {
					create: {
						key: 'education-and-employment.childcare',
						text: 'Childcare',
						namespace: { connect: { name: 'services' } },
					},
				},
			},
		})
		log(`Created service tag: ${childcare.name} (${childcare.id})`)

		/**
		 * DO NOT REMOVE BELOW
		 *
		 * This writes a record to the DB to register that this migration has run successfully.
		 */
		await jobPostRunner(jobDef)
	},
	def: jobDef,
} satisfies MigrationJob
