# Pinned dependencies

Sometimes a Renovate-proposed version reproducibly breaks something and gets deliberately skipped -
pinned below the version Renovate (or `pnpm`) would otherwise pick. Left alone, a pin like that tends to
get set once and then forgotten: nothing re-prompts anyone to check whether the upstream project has since
fixed the regression, so the project can sit on an old version indefinitely, long after a real fix shipped.

This doc, together with `scripts/check-pinned-deps.ts`, exists to make that re-checking mechanical instead
of relying on someone remembering to look. The two are kept in sync by hand:

- This file is the human-readable "what and why," including enough history that someone new to the repo
  doesn't have to reconstruct it from old commit messages.
- `scripts/check-pinned-deps.ts`'s `PINNED_DEPENDENCIES` array is the machine-readable version - same
  packages, plus the exact shell command that reproduces the regression, which is what actually gets rerun.

Add an entry to both whenever a Renovate-proposed version is deliberately skipped for a reproducible
regression - that is the only thing this list should ever track. A package drops off the "Currently
pinned" list (and the array) the moment it's genuinely unpinned again, whether that's because upstream
fixed it or because the app's own code changed to tolerate it - "pinned" should always mean "still
blocked," never "was blocked once."

## How the re-check runs

- **Locally, on demand**: `pnpm check:pinned-deps` runs the real check for every tracked entry - looks up
  the latest published version, and if it's newer than the pin, tries the bump and runs the check command.
  If it now passes, the bump is left in the working tree (package.json + `pnpm-lock.yaml`) ready to commit;
  if it still fails, everything is reverted and reinstalled so the tree is left clean either way.
- **`.husky/post-checkout`**: a lightweight nudge, not the real check. When checking out a
  `renovate/*`/`dependabot/*` branch that touches a tracked package's `package.json` entry, it prints a
  reminder to run `pnpm check:pinned-deps` - this is the moment reviewing one of these PRs locally already
  happens, so it's a cheap place to surface it rather than relying on memory.
- **`.github/workflows/check-pinned-deps.yml`**: the same check, runnable in CI. Currently
  `workflow_dispatch`-only (manual trigger, not yet on a `schedule`) - see the workflow file's own comment
  for why.

## Currently pinned

None, as of 2026-12-21.

## Resolved

### `@tanstack/react-query` - pinned 2026-12-15, resolved 2026-12-21

**Pinned at**: `5.105.0` (Renovate was proposing up to `5.108.7` at the time).

**Why**: a bisection (`c9a3ea327`, PR #2188's manual-apply commit) traced a real "Maximum update depth
exceeded" infinite re-render loop - reproducible in `SocialMediaDrawer`'s real-cache tests - to the exact
`5.105.0` -> `5.106.0` boundary, matching
[TanStack/query#12639](https://github.com/TanStack/query/issues/12639): a render loop when a query's
`placeholderData` and/or `select` result are recreated on every render (not referentially stable).

**Root cause, on our side**: `SocialMediaDrawer` and `CoverageArea` both combined `placeholderData` with an
inline `select` callback defined fresh on every render - exactly the unstable shape the upstream issue
describes. These were the _only_ two places in the repo with that pattern (every other `placeholderData`
usage pairs it with the stable `keepPreviousData` helper and no `select`).

**Resolution**: rather than re-pinning indefinitely, both components were fixed directly - `select`
moved to a module-scope stable function (or `useCallback` with correct deps) and `placeholderData` to a
stable reference (module constant or `useMemo`), so neither is recreated every render regardless of which
react-query version is installed. `@tanstack/react-query`, `@tanstack/react-query-devtools`, and
`@tanstack/eslint-plugin-query` were then bumped to `5.108.9` across `packages/ui`, `packages/api`,
`apps/app`, and `packages/eslint-config`.

**Verified**: the exact test that originally caught the loop (`SocialMedia.realCache.test.tsx`) passes on
`5.108.9`; full `@weareinreach/ui` suite (385/385), full `@weareinreach/api` suite, full monorepo
lint/type-check, and real-browser Playwright E2E (`crud` + `search`, `CI=1`) all pass.

### `jsdom` - pinned 2026-12-15, resolved 2026-12-21

**Pinned at**: `30.0.1` (Renovate was proposing `30.1.3`). `packages/ui` devDependency only - zero
production impact, test environment only.

**Why**: `30.1.3` breaks a Mantine Combobox/Popover interaction in jsdom-based tests
(`SearchBox.test.tsx`'s "3.4: selecting an org result navigates to /org/[slug]"). Matches
[jsdom/jsdom#4342](https://github.com/jsdom/jsdom/issues/4342) - jsdom 30.1.0's focus/pointer-event rewrite
means the first `user-event` click in a test is swallowed if an earlier test in the same file already
performed one. jsdom's maintainer closed that issue `not_planned`, declining to investigate because the
original report used a third-party library (Radix) - no fix was coming within the 30.x line.

**Resolution**: confirmed empirically that the _major_ version `31.3.0` (not proposed by Renovate, which
only offers non-major bumps by default - see "Automating the re-check" below) fixes it -
`SearchBox.test.tsx` passes 10/10 on `31.3.0` where it fails on `30.1.3`. Checked for the one documented
breaking change in `31.0.0` (the optional canvas backend moved from `canvas` to `@napi-rs/canvas`) - this
repo has zero canvas usage anywhere, so it doesn't apply.

**Verified**: full `@weareinreach/ui` suite (385/385), lint, and type-check all pass on `31.3.0`. (E2E is
unaffected either way - Playwright drives a real browser, not jsdom.)

## Why Renovate didn't offer the jsdom fix on its own

This repo's Renovate config (via the shared `github>weareinreach/renovate-config` base) extends Renovate's
built-in `:approveMajorUpdates` preset, which requires a manual checkbox in the "Dependency Dashboard" GitHub
issue before Renovate will even create a branch for _any_ major-version bump, repo-wide - not a jsdom-specific
block. `renovate/jsdom-31.x` was sitting there unchecked the whole time, same as dozens of other pending
majors. If a currently-tracked pinned dependency's fix also requires a major bump, check the Dependency
Dashboard issue for its `renovate/<package>-<major>.x` entry rather than assuming Renovate will surface it
unprompted.
