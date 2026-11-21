import { type MigrationJob } from '~db/prisma/dataMigrationRunner'
import { type JobDef } from '~db/prisma/jobPreRun'

/** Define the job metadata here. */
const jobDef: JobDef = {
	jobId: '2026-11-21_add-bluesky-social-media',
	title: 'add bluesky social media option',
	createdBy: 'Diana Garbarino',
	/** Optional: Longer description for the job */
	description: undefined,
}
/**
 * Job export - this variable MUST be UNIQUE
 */
export const job20261121_add_bluesky_social_media = {
	title: `[${jobDef.jobId}] ${jobDef.title}`,
	task: async (ctx, task) => {
		const { createLogger, generateId, formatMessage, jobPostRunner, prisma } = ctx
		/** Create logging instance */
		createLogger(task, jobDef.jobId)
		const log = (...args: Parameters<typeof formatMessage>) => (task.output = formatMessage(...args))

		const bluesky = await prisma.socialMediaService.create({
			data: {
				id: generateId('socialMediaService'),
				name: 'Bluesky',
				urlBase: ['https://bsky.app/profile/'],
				logoIcon: 'carbon:logo-bluesky',
				active: true,
				key: {
					create: {
						key: 'bluesky',
						text: 'Bluesky',
						namespace: { connect: { name: 'common' } },
					},
				},
			},
		})
		log(`Created social media service: ${bluesky.name} (${bluesky.id})`)

		/**
		 * DO NOT REMOVE BELOW
		 *
		 * This writes a record to the DB to register that this migration has run successfully.
		 */
		await jobPostRunner(jobDef)
	},
	def: jobDef,
} satisfies MigrationJob
