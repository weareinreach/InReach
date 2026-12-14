import { defineConfig } from 'vitest/config'

// Deliberately minimal - packages/api has no broader test infrastructure yet (no DB test container,
// no fixtures). This exists specifically to unit-test the permission-gating logic every new Content
// Search & Bulk Edit procedure depends on, without needing a live database - see
// lib/middleware/permissions.test.ts.
export default defineConfig({
	resolve: { tsconfigPaths: true },
	test: {
		environment: 'node',
		setupFiles: ['./test/setup.ts'],
		globals: false,
		coverage: {
			provider: 'v8',
			reporter: ['text', 'html', 'json-summary'],
			// `all: true` is supposed to include every source file in the report, not just ones a running
			// test happens to import - otherwise untested files are silently absent from the denominator
			// instead of showing as 0%. But `all: true` alone can't do that without `include` telling it what
			// the full set of trackable files actually is - without it, a file nothing imports just never
			// appears in the report at all (confirmed empirically: 11 of 15 files touched by the
			// service-description Crowdin bug fix were completely missing from the coverage output despite
			// `all: true` already being set). `reportOnFailure: true` because several suites have
			// intentionally-failing tests that confirm real bugs (see docs/Testing/) - without this, one red
			// test suppresses the whole coverage report for that run.
			all: true,
			include: [
				'router/**/*.ts',
				'lib/**/*.ts',
				'schemas/**/*.ts',
				'schemaBase/**/*.ts',
				'cache/**/*.ts',
				'formatters/**/*.ts',
				'google/**/*.ts',
				'hooks/**/*.ts',
				'trpc/**/*.ts',
			],
			reportOnFailure: true,
		},
	},
})
