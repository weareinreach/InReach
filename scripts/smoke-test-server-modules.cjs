#!/usr/bin/env node
/**
 * Catches "loads fine locally, crashes in the real deployed serverless function" bugs - specifically
 * dependency-override/CVE-patch changes that force a transitive package to a version that's no longer
 * loadable the way its CJS consumer expects (e.g. a `require()` of a package that's switched to ESM-only).
 * Added after the 2026-11-28 production incident where a pnpm override bumped `decode-uri-component` to a
 * pure-ESM release, breaking `geo.autocomplete` in production only: `@googlemaps/google-maps-services-js` ->
 * `query-string` -> `decode-uri-component`.
 *
 * Two things make this deliberately NOT a TypeScript/tsx script:
 *
 * 1. This must be a plain `require()` in an unmodified Node process. tsx (and most TS runners) quietly smooth
 *    over CJS/ESM interop as a convenience feature, which papers over exactly the failure mode this test
 *    exists to catch - it will report success even against a broken lockfile.
 * 2. Run with `--no-require-module` (see package.json's `smoke-test` script). Node 22.12+ can natively
 *    `require()` a synchronous ES module, which also masks this bug locally even in plain Node - but that was
 *    confirmed NOT to be available in whatever runtime restriction actually bundles/executes Vercel's
 *    serverless functions, since the exact `ERR_REQUIRE_ESM` from production only reproduces locally with
 *    this flag passed. If this flag is ever removed "to clean things up," this test stops testing anything.
 *
 * This requires the real npm packages that back packages/api's and packages/crowdin's third-party SDK wrapper
 * modules (packages/api/google/index.ts, packages/crowdin/api/index.ts + edge.ts,
 * packages/crowdin/ota/index.ts + edge.ts) - not those wrapper files themselves, so this has no dependency on
 * TypeScript, env validation, or anything else that isn't the actual question: can Node load this package's
 * module graph at all.
 *
 * Add an entry here whenever a new third-party SDK gets its own wrapper module under packages/api or
 * packages/crowdin - that's the pattern most likely to hit this class of bug again.
 */
const Module = require('node:module')
const path = require('node:path')

const targets = [
	{ fromPackage: '../packages/api/package.json', require: '@googlemaps/google-maps-services-js' },
	{ fromPackage: '../packages/crowdin/package.json', require: '@crowdin/crowdin-api-client' },
	{ fromPackage: '../packages/crowdin/package.json', require: '@crowdin/ota-client' },
]

let failures = 0

for (const { fromPackage, require: specifier } of targets) {
	process.stdout.write(`Requiring ${specifier} (as a dependency of ${fromPackage})... `)
	try {
		const scopedRequire = Module.createRequire(path.resolve(__dirname, fromPackage))
		scopedRequire(specifier)
		console.log('OK')
	} catch (error) {
		console.log('FAILED')
		console.error(error)
		failures += 1
	}
}

if (failures > 0) {
	console.error(`\n${failures} of ${targets.length} server module(s) failed to load.`)
	process.exit(1)
}

console.log(`\nAll ${targets.length} server modules loaded successfully.`)
