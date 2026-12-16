#!/usr/bin/env -S pnpm exec tsx
/**
 * Fails if any translation key the schema-generated data declares (`tsKey`/`tsNs` on an attribute or service
 * category) is missing from the committed English locale file it's supposed to live in.
 *
 * Added after two separate incidents (2025-07-24 commit d7abd268f, 2026-11-20 commit a948de598) where an
 * unrelated locale cleanup silently deleted keys this data still referenced - 18 strings lost across both,
 * undetected for over a year in one case, because nothing checked the two against each other. Both were
 * "update locales files" commits with no code/schema change alongside them, so a content-only diff is exactly
 * the kind of change this exists to catch - this check would have failed on either commit.
 *
 * Deliberately NOT based on sampling real app renders (e2e/browser runs only ever discover whichever subset
 * of attributes happened to render that run - confirmed non-deterministic in practice) - this walks the full
 * schema-generated source of truth instead, so the result is complete and the same on every run.
 *
 * Scope: anything with a `tsKey`/`tsNs` pair. `attributeCategory.ts`'s CATEGORYNAME keys are NOT covered -
 * they're keyed by a `tag` that doesn't map to the locale file's nested group name by any rule (e.g. tag
 * `organization-leadership` vs. json group `orgleader`), only by a hardcoded lookup table that doesn't exist
 * in the generated data. Covering that would mean guessing a mapping, not verifying one - left as a known gap
 * rather than a fragile guess.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { allAttributes } from '../packages/db/generated/allAttributes'
import { serviceCategory } from '../packages/db/generated/serviceCategory'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const localesDir = path.resolve(__dirname, '../apps/app/public/locales/en')

interface KeySource {
	tsKey: string
	tsNs: string
	label: string
}

const sources: KeySource[] = [
	...allAttributes.map((a) => ({ tsKey: a.tsKey, tsNs: a.tsNs, label: `attribute "${a.tag}"` })),
	...serviceCategory.map((c) => ({
		tsKey: c.tsKey,
		tsNs: c.tsNs,
		label: `service category "${c.category}"`,
	})),
]

const localeCache = new Map<string, Record<string, unknown>>()
const loadLocale = (ns: string): Record<string, unknown> => {
	const cached = localeCache.get(ns)
	if (cached) return cached
	const filePath = path.join(localesDir, `${ns}.json`)
	let parsed: Record<string, unknown>
	try {
		parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>
	} catch (err) {
		console.error(`Could not read/parse ${filePath}: ${(err as Error).message}`)
		parsed = {}
	}
	localeCache.set(ns, parsed)
	return parsed
}

const missing: string[] = []
for (const { tsKey, tsNs, label } of sources) {
	const dotIndex = tsKey.indexOf('.')
	if (dotIndex === -1) {
		missing.push(`${label}: tsKey "${tsKey}" (ns "${tsNs}") has no dot-separated group - can't check it`)
		continue
	}
	const group = tsKey.slice(0, dotIndex)
	const key = tsKey.slice(dotIndex + 1)
	const locale = loadLocale(tsNs)
	const groupObj = locale[group]
	const resolved =
		groupObj && typeof groupObj === 'object' && !Array.isArray(groupObj)
			? (groupObj as Record<string, unknown>)[key]
			: undefined
	if (resolved === undefined) {
		missing.push(`${label}: "${tsKey}" missing from locales/en/${tsNs}.json`)
	}
}

if (missing.length) {
	console.error(
		`\n✖ Locale completeness check failed - ${missing.length} key(s) referenced by the schema are missing from committed English locale files:\n`
	)
	missing.forEach((m) => console.error(`  - ${m}`))
	console.error(
		'\nEither restore the key (check git history - these are usually accidental deletions, not new ' +
			"gaps - see this script's header comment) or remove the attribute/category this key belongs to."
	)
	process.exit(1)
} else {
	console.log(`✓ Locale completeness check passed - ${sources.length} schema-declared keys all present.`)
}
