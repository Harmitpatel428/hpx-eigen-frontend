# Dependency overrides & triage policy

**Created:** 2026-12-09
**Scope:** `hpx-eigen-frontend` npm dependency tree

## Active override — `@sentry/bundler-plugins` -> `glob`

```json
"overrides": { "@sentry/bundler-plugins": { "glob": "^14.0.8" } }
```

Lifts `glob` 13.0.7 -> 14.0.8 and `minimatch` 10.2.6 -> 11.0.11 inside the
`@sentry/vite-plugin` subtree, clearing GHSA-c6wh-w8c3-cv3g,
GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4. `@sentry/bundler-plugins` pins
`glob@^13.0.6` and `@sentry/vite-plugin` has no release above 5.4.1 on the 5.x
line, so no in-range fix exists; the alternative was a 5 -> 11 major, declined.
Only the `glob` key is needed because glob@14.0.8 declares `minimatch@^11.0.8`.

API-verified rather than assumed: `@sentry/bundler-plugins/build/cjs/core/glob.js`
calls `glob.glob`, and glob@14.0.8 exports `glob` as a function.

**Remove this override** when `@sentry/bundler-plugins` accepts a patched glob,
or when `@sentry/vite-plugin` 11+ is adopted — at which point it is redundant.

## Toolchain note

npm 10.9.2 cannot resolve this dependency set: `npm install` and `npm ci` both
fail in arborist's peer-set loader (`Cannot read properties of null (reading`
`'edgesOut')`) while resolving vitest. npm 11.21.3 resolves it, and
`packageManager` pins it. `npm ci` works under 10.9.2 once the lockfile is
complete. Never run npm inside the workspace wrapper -- it writes the root
lockfile instead of this one.

## Dependabot triage policy
- minor/patch: verify in isolation (npm ci; npm audit and --omit=dev; build; full test suite) against main's baseline; merge on exact match.
- major, dev-only: verify; merge only on explicit approval with fully green evidence.
- major, production or build-engine: close on sight; take as a planned migration when a security or feature need arises.
- Security-labelled Dependabot updates are never closed on sight.
- Library majors are never suppressed via dependabot.yml ignore (that could delay security-relevant majors); docker node majors are suppressed because runtime upgrades are planned migrations.
- Grouped PRs: apply the strictest member's path; close the group if any member is close-on-sight; merge only when every member is individually mergeable, with explicit approval where a member requires it.
