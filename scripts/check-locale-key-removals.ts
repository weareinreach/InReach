#!/usr/bin/env -S pnpm exec tsx
/**
 * Flags any key a branch's `apps/app/public/locales/en/*.json` files removed relative to a base ref - not
 * blocking (a real removal is sometimes correct), just surfaced, since nothing else makes a silent deletion
 * visible at review time. Added for the same reason as check-locale-completeness.ts: both locale-deletion
 * incidents it traces back to were "update locales files" commits with no code/schema change alongside them
 *
 * - This is the general-purpose version of that check, independent of whether the schema still references the
 *   key (that's the completeness check's job; this one would have caught both incidents too, since it looks
 *   at the diff directly rather than needing a schema cross-reference).
 *
 * Usage: tsx scripts/check-locale-key-removals.ts [--base <git-ref>] (default base: origin/dev, falling back
 * to dev for a local checkout with no "origin" remote configured)
 *
 * In CI (.github/workflows/test.yml), this runs on every PR against the PR's base branch and fails the job if
 * it finds removals - not because every removal is wrong, but because this repo has no other gate that would
 * make a reviewer notice one. A genuinely intended removal passes by re-running with
 * ACKNOWLEDGE_LOCALE_REMOVALS=1 locally, or by adding "[acknowledge-locale-removals]" anywhere in the PR
 * description (checked via the PR_BODY env var the workflow passes through) - both are a deliberate, visible
 * opt-out, not a silent one.
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const localesDir = path.resolve(__dirname, '../apps/app/public/locales/en')
const repoRoot = path.resolve(__dirname, '..')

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

type FlatMap = Map<string, unknown>

const flatten = (obj: unknown, prefix: string, out: FlatMap): FlatMap => {
	if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
		for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
			flatten(v, prefix ? `${prefix}.${k}` : k, out)
		}
	} else {
		out.set(prefix, obj)
	}
	return out
}

const base = resolveBase()
const files = readdirSync(localesDir).filter((f) => f.endsWith('.json'))

const removalsByFile: Record<string, string[]> = {}

for (const file of files) {
	const relPath = `apps/app/public/locales/en/${file}`
	let baseContent: string
	try {
		baseContent = execFileSync('git', ['show', `${base}:${relPath}`], { cwd: repoRoot, encoding: 'utf8' })
	} catch {
		continue // file didn't exist at base - nothing removed from it
	}
	const headContent = readFileSync(path.join(localesDir, file), 'utf8')

	let baseJson: unknown
	let headJson: unknown
	try {
		baseJson = JSON.parse(baseContent)
		headJson = JSON.parse(headContent)
	} catch {
		continue // malformed JSON is a different problem for a different check
	}

	const baseFlat = flatten(baseJson, '', new Map())
	const headFlat = flatten(headJson, '', new Map())

	const removed = [...baseFlat.keys()].filter((k) => !headFlat.has(k))
	if (removed.length) removalsByFile[file] = removed
}

const totalRemoved = Object.values(removalsByFile).reduce((n, keys) => n + keys.length, 0)

if (!totalRemoved) {
	console.log(`✓ No locale keys removed relative to ${base}.`)
	process.exit(0)
}

console.error(`\n⚠ ${totalRemoved} locale key(s) removed relative to ${base}:\n`)
for (const [file, keys] of Object.entries(removalsByFile)) {
	console.error(`  ${file}:`)
	keys.forEach((k) => console.error(`    - ${k}`))
}

const acknowledged =
	!!process.env.ACKNOWLEDGE_LOCALE_REMOVALS ||
	!!process.env.PR_BODY?.includes('[acknowledge-locale-removals]')

if (acknowledged) {
	console.error(
		'\nAcknowledged - not failing. (ACKNOWLEDGE_LOCALE_REMOVALS or the PR description marker was set.)'
	)
	process.exit(0)
}

console.error(
	'\nIf these are intentional, re-run with ACKNOWLEDGE_LOCALE_REMOVALS=1, or add ' +
		'"[acknowledge-locale-removals]" anywhere in the PR description. If not, this is probably an accident ' +
		"- both incidents this check traces back to were (see this script's header comment)."
)
process.exit(1)
