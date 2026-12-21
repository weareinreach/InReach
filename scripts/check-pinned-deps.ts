#!/usr/bin/env -S pnpm exec tsx
/**
 * Re-checks every dependency this repo has deliberately pinned below the version Renovate would otherwise
 * propose, because the newer version reproducibly broke something (see docs/pinned-dependencies.md for the
 * full history and reasoning behind each entry).
 *
 * A pin like this tends to be set once and then forgotten - nothing re-prompts anyone to check whether
 * upstream has since fixed the regression, so the project can sit on an old version indefinitely even after a
 * real fix ships. This script automates exactly the manual process that resolved `@tanstack/react-query` and
 * `jsdom`'s pins on 2026-12-21: for each tracked package, look up the latest published version, and if it's
 * newer than the pin, temporarily bump it, install, and run the exact command that originally reproduced the
 * regression.
 *
 * - If the check now passes, the bump is left in the working tree (uncommitted) - including a now-current
 *   `pnpm-lock.yaml` - so it can be committed and opened as a PR.
 * - If the check still fails, every touched file is restored and reinstalled, so the working tree is left clean
 *   either way.
 *
 * Usage: tsx scripts/check-pinned-deps.ts Run the real check (local, interactive use) tsx
 * scripts/check-pinned-deps.ts --ci Same, plus write .pinned-deps-result.json for CI to read tsx
 * scripts/check-pinned-deps.ts --list-names Print just the tracked package names, one per line, no network
 * calls or installs. Used by .husky/post-checkout to cheaply decide whether a dependency-bump branch is worth
 * flagging.
 *
 * Add an entry to PINNED_DEPENDENCIES (and to docs/pinned-dependencies.md) whenever a Renovate-proposed
 * version is deliberately skipped for a reproducible regression - that is the only thing this list should
 * ever track; removing the entry is how to signal "this is unpinned again," not relying on tribal memory.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')
const resultFilePath = path.join(repoRoot, '.pinned-deps-result.json')

interface PinnedDependency {
	/** Exact npm package name. */
	name: string
	/** Every package.json that pins this dependency - all are kept in lockstep. */
	packageJsonPaths: string[]
	/** The version currently pinned in those files - used only to skip the lookup if it's already current. */
	pinnedVersion: string
	/** Short description of the regression this pin avoids, and where it's tracked upstream. */
	reason: string
	/** Shell command that reproduces the regression - must fail on the pinned version, pass once fixed. */
	checkCommand: string
}

// Empty as of 2026-12-21: both prior entries (@tanstack/react-query, jsdom) were resolved for real rather
// than left pinned - see docs/pinned-dependencies.md's "Resolved" section for that history, and the shape
// to follow for the next one:
//
// {
// 	name: '@tanstack/react-query',
// 	packageJsonPaths: ['packages/ui/package.json', 'packages/api/package.json', 'apps/app/package.json'],
// 	pinnedVersion: '5.105.0',
// 	reason: 'Render loop when placeholderData/select are recreated every render - TanStack/query#12639',
// 	checkCommand:
// 		'pnpm --filter @weareinreach/ui exec vitest run components/data-display/ContactInfo/SocialMedia.realCache.test.tsx',
// },
const PINNED_DEPENDENCIES: PinnedDependency[] = []

const args = process.argv.slice(2)
const isCi = args.includes('--ci')
const listNamesOnly = args.includes('--list-names')

if (listNamesOnly) {
	for (const dep of PINNED_DEPENDENCIES) console.log(dep.name)
	process.exit(0)
}

const getLatestVersion = async (pkg: string): Promise<string> => {
	const res = await fetch(`https://registry.npmjs.org/${encodeURIComponent(pkg)}/latest`)
	if (!res.ok) throw new Error(`npm registry lookup failed for ${pkg}: HTTP ${res.status}`)
	const data = (await res.json()) as { version: string }
	return data.version
}

/** Replaces `"<pkg>": "<anything>"` with the new version in one package.json. Returns the original contents. */
const setPinnedVersion = (relativePath: string, pkg: string, version: string): string => {
	const fullPath = path.join(repoRoot, relativePath)
	const original = readFileSync(fullPath, 'utf8')
	const escapedPkg = pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
	const pattern = new RegExp(`("${escapedPkg}"\\s*:\\s*")[^"]+(")`)
	if (!pattern.test(original)) {
		throw new Error(`Could not find a "${pkg}" version entry in ${relativePath}`)
	}
	writeFileSync(fullPath, original.replace(pattern, `$1${version}$2`))
	return original
}

interface CheckResult {
	name: string
	pinnedVersion: string
	latestVersion: string
	resolved: boolean
}

const main = async () => {
	const results: CheckResult[] = []

	if (!PINNED_DEPENDENCIES.length) {
		console.log('No pinned dependencies are currently tracked - nothing to check.')
	}

	for (const dep of PINNED_DEPENDENCIES) {
		console.log(`\n=== ${dep.name} (pinned at ${dep.pinnedVersion}) ===`)

		const latest = await getLatestVersion(dep.name)
		if (latest === dep.pinnedVersion) {
			console.log(`Still the latest published version - nothing to retry.`)
			continue
		}

		console.log(`Newer version available: ${latest}`)
		console.log(`Originally pinned because: ${dep.reason}`)
		console.log(`Trying the bump, then running: ${dep.checkCommand}`)

		const originalFiles = dep.packageJsonPaths.map((p) => [p, setPinnedVersion(p, dep.name, latest)] as const)
		execFileSync('pnpm', ['install'], { cwd: repoRoot, stdio: 'inherit' })

		let passed = false
		try {
			execFileSync('sh', ['-c', dep.checkCommand], { cwd: repoRoot, stdio: 'inherit' })
			passed = true
		} catch {
			passed = false
		}

		if (passed) {
			console.log(`\n✓ ${dep.name}@${latest} passes now - leaving the bump in the working tree to commit.`)
		} else {
			console.log(`\n✗ ${dep.name}@${latest} still fails - reverting to ${dep.pinnedVersion}.`)
			for (const [p, original] of originalFiles) {
				writeFileSync(path.join(repoRoot, p), original)
			}
			execFileSync('pnpm', ['install'], { cwd: repoRoot, stdio: 'inherit' })
		}

		results.push({
			name: dep.name,
			pinnedVersion: dep.pinnedVersion,
			latestVersion: latest,
			resolved: passed,
		})
	}

	if (isCi) {
		rmSync(resultFilePath, { force: true })
		writeFileSync(
			resultFilePath,
			JSON.stringify({ anyResolved: results.some((r) => r.resolved), results }, null, 2)
		)
	}
}

main().catch((err: unknown) => {
	console.error(err)
	process.exit(1)
})
