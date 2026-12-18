# RUN-WF-PHASE0 — Vercel Workflows, Phase 0 (repo spike on a branch)

Branch `wf-phase0`, cut from local `main` at `acc8684` (the DURABLE-ENGINE-DECISION commit; that one
docs commit was not yet on `origin/main`, so it rides on this branch too). Not merged, `main` not touched.
Spec: `docs/aria/DURABLE-ENGINE-DECISION.md` → "Phase 0".

## Summary (read this)

- **Status: the preview build is READY. A hosted run has NOT been proven yet.** The trigger route needs `CRON_SECRET`. That secret is not on this box, and it was not read from Vercel, because env values are off-limits unattended. One founder command finishes the proof (below).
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
| pre-push hook (on `git push origin wf-phase0`) | **ran, green**: canon-rail-guard, one-exit guard, provenance guard, tsc 0, vitest **298 files / 2530 tests passed** |

## Hosted proof

Pushed `82c6f28` to `origin/wf-phase0` only. Preview deployment `dpl_BuAeaD9Tin3QeP8gmXrUkDxqQSp6` reached **READY**. It was in the queue about 6 min, and the build itself (`Build Completed … [9m]`) ran Next **14.2.35**, `npm run build`, with the Sentry auth token present, so it used the full `withSentryConfig(withWorkflow(...))` path.
Alias: `aria-saas-fot6-git-wf-phase0-chahat-kansals-projects.vercel.app`.

Build-log lines that matter (read via the Vercel MCP):
- `✓ Compiled workflows in 3.7s (20 steps, 1 workflow)`: the route builder ran on Vercel before `next build`.
- `⚠ Unrecognized key(s) in object: 'runAfterProductionCompile' at "compiler"` and `'serverExternalPackages', 'turbopack'`. This is **expected and harmless on Next 14**. These are the SDK's Next 15/16 keys. The one that matters (the externals) is covered by the Next 14 key above. `runAfterProductionCompile` only copies the workflow diagnostics manifest, so the Vercel dashboard's workflow *graph view* may be missing on Next 14 (unverified). Runs themselves do not depend on it.
- `✓ Compiled successfully`, then lint and types, then `Build Completed`, then `Deployment completed`. No new warnings came from the workflow code. The other warnings are pre-existing: Sentry deprecations, the `<img>` lint warning, the Upstash edge warning, and `manifest.webmanifest`.

Live probes (19 Dec 2026):
- `POST /api/workflows/phase0-ping` with no auth returned **401 `{"error":"Unauthorized"}`**. That body is the route's own `verifyCronAuth`, not a Vercel SSO page, so **this preview has no Deployment Protection** in the way. It also shows that the route's function cold-started and loaded `workflow/api`, which pulls in `@workflow/core/runtime/world-init`, without crashing.
- Runtime logs for the deployment over the last 30 min: **0 error lines**.

**Not proven: a hosted run reaching `completed`.** That needs `CRON_SECRET`, which this worker does not have. Founder, run this once (replace `$CRON_SECRET` with the value set on the Vercel project; whether Preview has one is **unverified**):

```
H=https://aria-saas-fot6-git-wf-phase0-chahat-kansals-projects.vercel.app
curl -s -X POST -H "Authorization: Bearer $CRON_SECRET" $H/api/workflows/phase0-ping        # -> {"runId":"wrun_..."}
sleep 20
curl -s -H "Authorization: Bearer $CRON_SECRET" "$H/api/workflows/phase0-ping?runId=<runId>"  # want status "completed", two timestamps ~5 s apart
```
Then check **Vercel → aria-saas-fot6 → Workflows**, where the run should be listed. In runtime logs, query `wf-phase0` to see two `[wf-phase0] step …` lines.

If the run sits at `pending` or `running` with errors in the logs, the likely suspect is the Next-14 externals list. The decision doc's fallback (connect Inngest) applies only if it cannot be fixed.

## To merge (founder decision — nothing here merges itself)

1. Run the curl proof above and get `status: "completed"`. **This is the Phase 0 gate, and it is still open.**
2. Rebase or merge `wf-phase0` onto current `main`, because other workers have committed there since. Then re-run `tsc`, vitest and the hook (RULE 14), and resolve `package-lock.json` by re-running `npm install` rather than hand-merging.
3. Accept the lockfile re-hoists listed above, especially `@vercel/functions` 3.6.1→3.13.0.
4. Decide whether the proof route ships to prod. It is harmless (fail-closed, no data). Keep it as a health check, or remove it in Phase 1 (removal is a founder call under RULE 0).
5. Only then start Phase 1 (`scheduled-reports-daily` → `start()`), per the decision doc.
