const fs = require('node:fs')
const path = require('node:path')

const SKIP_DIRS = new Set(['node_modules', '.next', '.turbo', 'dist', 'storybook-static', '.git'])

/**
 * Finds every file under `dir` containing a `codegen:start {preset: barrel...}` directive, without relying on
 * ESLint at all - a plain recursive directory walk, string-matched.
 */
const findBarrelFiles = (dir) => {
	const found = []
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		if (entry.name.startsWith('.') && entry.name !== '.storybook') continue
		const fullPath = path.join(dir, entry.name)
		if (entry.isDirectory()) {
			if (SKIP_DIRS.has(entry.name)) continue
			found.push(...findBarrelFiles(fullPath))
		} else if (entry.isFile() && /\.(ts|tsx|js)$/.test(entry.name)) {
			const content = fs.readFileSync(fullPath, 'utf8')
			if (content.includes('codegen:start {preset: barrel')) {
				found.push(fullPath)
			}
		}
	}
	return found
}

/**
 * Checks every codegen-managed barrel file under `cwd` is actually up to date with what
 * eslint-plugin-codegen's barrel preset would currently generate for it - independent of ESLint's own
 * `--cache` behavior (a fresh `ESLint` instance here, with `cache: false`, not the CLI's cache file).
 *
 * This exists because ESLint's cache is keyed to each linted file's own content - the barrel preset reads
 * _other_ files (the directory it lists), so adding/removing a sibling file doesn't invalidate the barrel
 * file's own cache entry. Confirmed live (2026-12-11): a barrel silently missing two real exports for several
 * commits, caught only by a manual audit, not by `pnpm lint` with a cache left over from before those files
 * existed. `eslint --cache` in the normal lint script is fine for everyday local editing; this check is the
 * one that can't be fooled by a stale cache, since it never writes or reads one.
 *
 * @param {string} cwd - The package root to search and lint from (its own eslint.config.js applies).
 * @returns {Promise<{ filePath: string; message: string }[]>} - Empty if every barrel is current.
 */
const checkCodegenBarrels = async (cwd) => {
	const barrelFiles = findBarrelFiles(cwd)
	if (barrelFiles.length === 0) return []

	// Lazy require: only packages that call this need `eslint` loaded at all.
	const { ESLint } = require('eslint')
	const eslint = new ESLint({ cwd, cache: false })
	const results = await eslint.lintFiles(barrelFiles)

	return results.flatMap((result) =>
		result.messages
			.filter((message) => message.ruleId === 'codegen/codegen')
			.map((message) => ({ filePath: result.filePath, message: message.message }))
	)
}

module.exports = { checkCodegenBarrels, findBarrelFiles }
