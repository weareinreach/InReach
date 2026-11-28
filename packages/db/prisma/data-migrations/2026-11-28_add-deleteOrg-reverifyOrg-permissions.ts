import { type MigrationJob } from '~db/prisma/dataMigrationRunner'
import { type JobDef } from '~db/prisma/jobPreRun'

/** Define the job metadata here. */
const jobDef: JobDef = {
	jobId: '2026-11-28_add-deleteOrg-reverifyOrg-permissions',
	title: 'add deleteOrg/reverifyOrg permission records (issue #2115, step 1 of 3)',
	createdBy: 'Diana Garbarino',
	description:
		"Creates the `deleteOrg` and `reverifyOrg` Permission rows ahead of giving the org edit page's " +
		'Delete/Reverify EditModeBar actions their own dedicated permission entries - they currently all ' +
		"borrow `createOrg` via `createNewOrgQuick`. This migration only creates the rows; it doesn't grant " +
		"them to any role or change what any handler checks, so no one's access changes yet. " +
		'`publishOrg`/`unpublishOrg` already existed before this. See GitHub issue #2115.',
}
/**
 * Job export - this variable MUST be UNIQUE
 */
export const job20261128_add_deleteOrg_reverifyOrg_permissions = {
	title: `[${jobDef.jobId}] ${jobDef.title}`,
	task: async (ctx, task) => {
		const { createLogger, generateId, formatMessage, jobPostRunner, prisma } = ctx
		/** Create logging instance */
		createLogger(task, jobDef.jobId)
		const log = (...args: Parameters<typeof formatMessage>) => (task.output = formatMessage(...args))

		const newPermissions: Array<{ name: string; description: string }> = [
			{
				name: 'deleteOrg',
				description:
					"Delete an organization, via the org edit page's EditModeBar - not yet granted to any role.",
			},
			{
				name: 'reverifyOrg',
				description:
					"Reverify an organization, via the org edit page's EditModeBar - not yet granted to any role.",
			},
		]

		for (const { name, description } of newPermissions) {
			const existing = await prisma.permission.findUnique({ where: { name } })
			if (existing) {
				log(`Skipped creating "${name}" - already exists (${existing.id})`)
				continue
			}
			const created = await prisma.permission.create({
				data: { id: generateId('permission'), name, description },
			})
			log(`Created permission: ${created.name} (${created.id})`)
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
