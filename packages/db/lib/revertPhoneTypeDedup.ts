/**
 * Reverts `2026-11-27_phonetype-dedup-complete`'s reclassification pass: reads the most recent backup written
 * to `packages/db/crowdin-backups/phonetype-dedup/` (or a specific file passed as the first CLI arg) and
 * undoes every phone's type/description change, and recreates every deleted TranslationKey.
 *
 * One limitation, same as the hide/delete-by-publish-status work's own documented caveat: a description whose
 * Crowdin string was deleted via `removeSingleKey` cannot get its exact original Crowdin ID back - recreating
 * it here makes a _new_ Crowdin string with the same text, under the same deterministic key.
 *
 * Does NOT remove the new PhoneType rows (Main/Toll-Free/Mobile/TTY/Other) or un-rename Hotline/Helpline -
 * those are harmless to leave in place even after reverting every phone off of them, and forcibly deleting
 * type definitions is a separate, much higher-risk decision than reverting data this job just wrote.
 *
 * Run: `pnpm with-env tsx ./lib/revertPhoneTypeDedup.ts [path/to/backup.json]`
 */
import fs from 'node:fs'
import path from 'node:path'

import { addSingleKey } from '@weareinreach/crowdin/api'

import { prisma } from '..'
import { generateId } from './idGen'
import { type PhoneTypeDedupBackup } from '../prisma/data-migrations/2026-11-27_phonetype-dedup-complete'

const BACKUP_DIR = path.resolve(__dirname, '../crowdin-backups/phonetype-dedup')

/**
 * A CLI-supplied path is treated as a filename within `BACKUP_DIR` only, never an arbitrary path - `basename`
 * strips any `../` traversal before it's ever joined, so this can't be pointed at a file outside that
 * directory.
 */
const resolveBackupFile = (argPath: string | undefined) => {
	if (argPath) {
		return path.join(BACKUP_DIR, path.basename(argPath))
	}
	const files = fs
		.readdirSync(BACKUP_DIR)
		.filter((f) => f.endsWith('.json'))
		.sort()
	const latest = files.at(-1)
	if (!latest) {
		throw new Error(`No backup files found in ${BACKUP_DIR}`)
	}
	return path.join(BACKUP_DIR, latest)
}

const run = async () => {
	const file = resolveBackupFile(process.argv[2])
	console.log(`Reverting from backup: ${file}`)
	const backup = JSON.parse(fs.readFileSync(file, 'utf-8')) as PhoneTypeDedupBackup

	let phonesReverted = 0
	let descriptionsRecreated = 0
	// Sequential, not parallel, is deliberate here - this is a rare, manually-triggered revert, not a hot
	// path, and each Crowdin API call should stay rate-limit-friendly rather than firing all at once. Every
	// `await` below is NOSONAR'd for exactly this reason.
	for (const entry of backup.phones) {
		if (entry.clearedDescription) {
			const { ns, key, text } = entry.clearedDescription
			const crowdinId = (await addSingleKey({ isDatabaseString: true, key, text })).id // NOSONAR
			await prisma.translationKey.create({ data: { ns, key, text, crowdinId } }) // NOSONAR
			const freeTextId = generateId('freeText')
			await prisma.freeText.create({ data: { id: freeTextId, tsKey: { connect: { ns_key: { ns, key } } } } }) // NOSONAR
			const restoredData = { phoneType: { disconnect: true }, description: { connect: { id: freeTextId } } }
			await prisma.orgPhone.update({ where: { id: entry.phoneId }, data: restoredData }) // NOSONAR
			descriptionsRecreated += 1
		} else {
			const clearedData = { phoneType: { disconnect: true } }
			await prisma.orgPhone.update({ where: { id: entry.phoneId }, data: clearedData }) // NOSONAR
		}
		phonesReverted += 1
	}

	let orphansRecreated = 0
	for (const orphan of backup.orphansDeleted) {
		const crowdinId = (await addSingleKey({ isDatabaseString: true, key: orphan.key, text: orphan.text })).id // NOSONAR
		const orphanData = { ns: orphan.ns, key: orphan.key, text: orphan.text, crowdinId }
		await prisma.translationKey.create({ data: orphanData }) // NOSONAR
		orphansRecreated += 1
	}

	console.log(
		`Reverted ${phonesReverted} phones (${descriptionsRecreated} descriptions recreated with new Crowdin strings), recreated ${orphansRecreated} orphaned TranslationKey rows.`
	)
	await prisma.$disconnect()
}
run().catch((error: unknown) => {
	console.error(error)
	process.exitCode = 1
})
