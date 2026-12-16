#!/usr/bin/env -S pnpm exec tsx
/**
 * Non-blocking: prints a GitHub Actions `::warning::` annotation (visible on the PR's Files/Checks tab) for
 * every package.json in the repo whose version pin changed for a "trust boundary" dependency - one whose
 * fallback/retry/error-handling semantics the app's correctness actually depends on, as opposed to a
 * dependency whose behavior change would just be a visible crash or type error.
 *
 * Why non-blocking: the root cause of the `gov-dist` incident (see next-i18next.config.mjs's
 * missingKeyReporter comment) was exactly this class of change - PR #2031 bumped `i18next-chained-backend`
 * and friends, and a green test suite gave no signal, because the change was a silent fallback-semantics
 * shift that only a changelog or a source read would have surfaced. Tests passing was never going to catch
 * it; what would have is a human reading that specific package's release notes before merging. This script
 * can't force that reading to happen, but it can make sure the PR doesn't go by unnoticed the way #2031 did
 *
 * - This repo auto-merges routine dependency PRs (see .github/workflows/approve.yml), so a hard failure here
 *   would either break that pipeline or train everyone to bypass it; a loud, visible annotation does not.
 *
 * Add a package to WATCHED_PACKAGES whenever a dependency bump causes or almost causes a production incident
 * through changed-not-broken behavior - that's the pattern this list exists to catch, not "any dependency
 * with a lot of stars."
 */
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')

const WATCHED_PACKAGES = [
	// The gov-dist incident's own package family - fallback/retry/batching semantics the app depends on.
	'i18next',
	'react-i18next',
	'next-i18next',
	'i18next-chained-backend',
	'i18next-http-backend',
	'i18next-multiload-backend-adapter',
	'i18next-browser-languagedetector',
	'i18next-intervalplural-postprocessor',
	'i18next-hmr',
	// Auth/session semantics.
	'next-auth',
	'@auth/core',
	// Request/response and data-fetching contract.
	'@trpc/client',
	'@trpc/server',
	'@trpc/react-query',
	'@trpc/next',
	'@trpc/tanstack-react-query',
	'next',
	// DB correctness/migration semantics.
	'prisma',
	'@prisma/client',
	'@prisma/adapter-pg',
	// UI component behavior - the 2026-08-19 v7->v9 jump (skipping v8) is the suspected root cause of a
	// whole bug family (Select/Popover/Menu/Table/phone-entry) discovered well after the fact, the same
	// "merged with an empty PR template, no written reasoning, behavior silently changed" shape as the
	// i18next incident this whole watch list traces back to.
	'@mantine/core',
	'@mantine/hooks',
	'@mantine/form',
	'@mantine/dates',
	'@mantine/notifications',
	'@mantine/carousel',
	'@mantine/nprogress',
]

const argBaseIndex = process.argv.indexOf('--base')
const explicitBase = argBaseIndex !== -1 ? process.argv[argBaseIndex + 1] : undefined

const resolveBase = (): string => {
	if (explicitBase) return explicitBase
	try {
		execFileSync('git', ['rev-parse', '--verify', 'origin/dev'], { cwd: repoRoot, stdio: 'ignore' })
		return 'origin/dev'
	} catch {
		return 'dev'
	}
}

const base = resolveBase()

let diff: string
try {
	diff = execFileSync('git', ['diff', `${base}...HEAD`, '--', '**/package.json'], {
		cwd: repoRoot,
		encoding: 'utf8',
		maxBuffer: 1024 * 1024 * 16,
	})
} catch (err) {
	console.error(`Could not diff package.json files against ${base}: ${(err as Error).message}`)
	process.exit(0) // never block the build over a diffing problem - this check is advisory only
}

const changedLines = diff.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++'))

const hits = new Map<string, Set<string>>()
for (const pkg of WATCHED_PACKAGES) {
	const pattern = new RegExp(`"${pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:`)
	for (const line of changedLines) {
		if (pattern.test(line)) {
			if (!hits.has(pkg)) hits.set(pkg, new Set())
			hits.get(pkg)?.add(line.trim())
		}
	}
}

if (!hits.size) {
	console.log(`✓ No trust-boundary dependency version changes detected relative to ${base}.`)
	process.exit(0)
}

console.log(
	`::warning::Trust-boundary dependency change(s) detected relative to ${base} - see job log for details`
)
console.log(
	'\nThese are flagged because a past incident (the `gov-dist` raw-slug bug) traced back to one of ' +
		"these libraries' internals changing behavior on upgrade with a fully green test suite - before " +
		'merging, check the changelog/release notes for the actual version jump, not just that tests pass:\n'
)
for (const [pkg, lines] of hits) {
	console.log(`  ${pkg}:`)
	lines.forEach((l) => console.log(`    ${l}`))
}
process.exit(0) // advisory only - see header comment
