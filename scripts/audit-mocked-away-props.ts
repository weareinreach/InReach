#!/usr/bin/env -S pnpm exec tsx
/**
 * One-time (re-runnable) audit, not a CI gate: for each component test file, finds field names that are set
 * to a trivially-empty value (`null`, `undefined`, `[]`, `{}`) in _every_ occurrence in that file, when the
 * field appears at least twice. That's the exact shape of the gap this traces back to - every test in
 * ServiceEditDrawer/index.test.tsx passed `serviceAreas: null`, so the real `gov-dist` rendering logic had
 * never been exercised by any test, ever, until this session added one. A field that's sometimes null and
 * sometimes populated is fine (that's deliberate test variation); a field that's ALWAYS the empty case is a
 * candidate for "nobody ever wrote the populated-data test."
 *
 * Deliberately a plain regex scan over `.mockReturnValue(`/`.mockResolvedValue(`/`.mockImplementation(` call
 * text, not a real AST parse - this codebase's mocks are consistently formatted that way (Prettier), and a
 * human is reading the output regardless, so an approximate-but-fast signal is the right tradeoff for a
 * one-time audit. False positives/negatives are expected; re-run and re-read after acting on findings, don't
 * wire this into CI as a hard gate.
 *
 * Usage: tsx scripts/audit-mocked-away-props.ts [directory] (default: packages/ui)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')

const walk = (dir: string, out: string[] = []): string[] => {
	for (const entry of readdirSync(dir)) {
		if (
			entry === 'node_modules' ||
			entry === '.next' ||
			entry === 'storybook-static' ||
			entry === 'coverage'
		) {
			continue
		}
		const full = path.join(dir, entry)
		if (statSync(full).isDirectory()) {
			walk(full, out)
		} else if (entry.endsWith('.test.tsx') || entry.endsWith('.test.ts')) {
			out.push(full)
		}
	}
	return out
}

const targetDir = path.resolve(repoRoot, process.argv[2] ?? 'packages/ui')
const files = walk(targetDir)

const EMPTY_VALUE = /^(null|undefined|\[\]|\{\})$/

interface FieldStat {
	total: number
	empty: number
}

let filesWithFindings = 0

for (const file of files) {
	const text = readFileSync(file, 'utf8')
	const fieldPattern = /(?:^|[{,\s])([a-zA-Z_$][\w$]*)\s*:\s*([^\n,{}]+?)(?=,|\n|\})/g

	const stats = new Map<string, FieldStat>()
	let match: RegExpExecArray | null
	while ((match = fieldPattern.exec(text))) {
		const [, field, rawValue] = match
		if (!field || rawValue === undefined) continue
		const value = rawValue.trim()
		const stat = stats.get(field) ?? { total: 0, empty: 0 }
		stat.total += 1
		if (EMPTY_VALUE.test(value)) stat.empty += 1
		stats.set(field, stat)
	}

	const findings = [...stats.entries()].filter(([, s]) => s.total >= 2 && s.empty === s.total)
	if (findings.length) {
		filesWithFindings += 1
		console.log(`\n${path.relative(repoRoot, file)}`)
		findings.forEach(([field, s]) =>
			console.log(`  - "${field}" is always empty/null (${s.total} occurrences)`)
		)
	}
}

console.log(
	`\n${filesWithFindings} of ${files.length} file(s) scanned have at least one always-empty field. ` +
		'Each is a candidate for "this real data shape has never been rendered in any test" - not a ' +
		'confirmed bug on its own. Read the component to judge whether the field matters.'
)
