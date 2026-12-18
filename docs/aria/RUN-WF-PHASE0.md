# RUN-WF-PHASE0 — Vercel Workflows, Phase 0 (repo spike on a branch)

Branch `wf-phase0`, cut from local `main` at `acc8684` (the DURABLE-ENGINE-DECISION commit; that one
docs commit was not yet on `origin/main`, so it rides on this branch too). Not merged, `main` not touched.
Spec: `docs/aria/DURABLE-ENGINE-DECISION.md` → "Phase 0".

## Summary (read this)

- **Status:** see "Hosted proof" below. It is filled in after the preview deploy.
- **What landed:** `workflow` 5.13.0 + `@workflow/next` 5.1.17 (exact pins). `next.config.mjs` is wrapped
  `withSentryConfig(withWorkflow(nextConfig))`. A no-data proof workflow and a CRON_SECRET trigger route.
- **One real Next 14 trap found and fixed:** `withWorkflow` externalises `@vercel/oidc`, `@vercel/cli-auth`
  and `@napi-rs/keyring` through `serverExternalPackages`, which is a Next 15 key that Next 14 ignores. The SDK's
  own source says that if they are bundled, "page-data collection" fails. They were added to Aria's existing
  `experimental.serverComponentsExternalPackages`, which is the Next 14 key. The change is additive and has a test.

## Changes

| file | change |
|---|---|
| `package.json`, `package-lock.json` | + `workflow` 5.13.0, + `@workflow/next` 5.1.17 (exact). See "lockfile side effects" |
| `next.config.mjs` | import `withWorkflow`. Three externals appended (nothing removed). Export is `withSentryConfig(withWorkflow(nextConfig))` with the token, `withWorkflow(nextConfig)` without it |
| `.gitignore` | + `src/app/.well-known/workflow/`, the generated routes. The generator also writes its own `.gitignore` there |
| `src/workflows/phase0-ping.ts` | new. `'use workflow'`: `pingStep` → `sleep('5s')` → `pingStep`. Steps only log and return a timestamp |
| `src/app/api/workflows/phase0-ping/route.ts` | new. `POST` → `start()` → `{runId}`. `GET ?runId=` → `{status, returnValue}`. Both are behind `verifyCronAuth`, which fails closed |
| `src/lib/ops/build-memory.test.ts` | **changed, not removed.** The config export is now an async function, as Next allows. The test resolves it the way Next does, then asserts the same three BUILD-MEM-1 facts. The reason is written in the file |
| `src/lib/ops/workflow-config.test.ts` | new. 5 tests run the **resolved** config's webpack function against a blank config. They check that the `sharp$`/`onnxruntime-node$` aliases and the `.mjs` ESM rule survive and the workflow loader is added. They also check that all 9 pre-existing externals and both pre-existing tracing includes are kept, and that build id, headers and redirects are still configured |

**Middleware:** no change. The `src/middleware.ts` matcher is an explicit allow-list (`/`, `/login`, `/admin/*`, …, `/api/public/*`, `/pos/terminal`, `/api/pos/sale`). It matches neither `/.well-known/workflow/*` nor `/api/workflows/*`.

**vercel.json:** the generated `/.well-known/workflow/v1/*` routes fall outside every `src/app/api/**` glob, so they get the platform default duration. The trigger route falls under `src/app/api/**/*.ts` and gets 60 s, which is enough for a `start()`.

## Lockfile side effects (read before merge)

Installing the SDK re-hoisted 7 packages that already existed. All of them still satisfy the ranges in `package.json`:
`@vercel/functions` 3.6.1→3.13.0 (direct dep `^3.6.1`, minor) · `@vercel/oidc` 3.5.0→5.1.0 (hoisted; `@vercel/queue` and
`@vercel/sandbox` keep their own nested 3.x copies) · `acorn` 8.16→8.19 · `enhanced-resolve` 5.22→5.26 · `semver` 7.8.5→7.8.6 ·
`watchpack` 2.5.1→2.6.4 · `ws` 8.21→8.23.3. One package was removed from the tree, and 225 lock entries were added.

## Gates

| gate | result |
|---|---|
| `npx tsc --noEmit` (6 GB heap) | **0**. Run twice: once before the generated routes existed and once with them present. The first attempt was OOM-killed (137) while other workers' tsc ran; the retry was clean |
| vitest: `src/lib/ops/build-memory.test.ts` + `workflow-config.test.ts` + `src/lib/auth` + `src/lib/cron` | green (8 + 5) |
| mutation 1: drop `'@vercel/oidc'` from the externals | `workflow-config.test.ts` **1 failed**, then restored |
| mutation 2: export `nextConfig` without `withWorkflow` | `workflow-config.test.ts` **red** (beforeAll assertion, 5 skipped), then restored |
| (pre-change) `build-memory.test.ts` against the wrapped config | **2 failed**. That is the test catching the export-shape change, and why it was updated |
| canon-rail-guard `--base=main` | pass |
| `next lint` on new files + the generated `.well-known` routes | no warnings or errors. The generated files carry `/* eslint-disable */` |
| workflow route builder (config evaluated at `phase-production-build`, the same code `next build` runs first) | **OK in ~6 s**: "Compiled workflows (20 steps, 1 workflow)". The manifest has exactly `phase0Ping` and `pingStep` from `src/`. The other 19 steps are SDK built-ins. No other repo file was picked up |
| `npm run build` locally | **not run.** It cannot complete on this 7 GB shared box. The Vercel preview build is the build gate |
| pre-push hook | see "Hosted proof" |

## Hosted proof

_Filled in after the push. See below._
