# DURABLE-ENGINE-DECISION — Vercel Workflows or connect Inngest (SUBSTRATE move 4)

Written 19 Dec 2026, worker W, SUBSTRATE sprint. Research and recommendation only. No repo code was changed.
Every third-party fact below has a source and the date it was read. Anything without one says **unverified**.

## Recommendation (5 lines)

1. **Use Vercel Workflows (`workflow` 5.x, the Workflow SDK).** It needs no new account or keys, and it builds and runs on Aria's exact Next 14.2.35 + React 18.2 stack. Both were proven in a scratch spike, not taken from a doc.
2. Its model matches Aria Works. An approval is a hook keyed by plan id, there is no cap on sleep or run length, and a suspended run uses no compute.
3. Inngest's Free plan is a poor fit for multi-day approvals and parallel lanes. It caps run length at 30 days, allows 5 concurrent steps, keeps 24 h of history, and pauses when the quota runs out. Pro starts at $99/mo.
4. Inngest's real advantages are GA per-key concurrency and code that already exists. Workflows' lock is `experimental_lock`, so per-resource locks stay on Aria's own DB claim (`run.ts`) until that lock is GA.
5. First move is `scheduled-reports-daily`, because it is idempotent and already step-shaped. Then Works `runPlan`, then the h01–h23 dispatcher. Leave the Inngest files dormant: do not delete them (RULE 0). Retiring them is a separate decision.

## Evidence

### (a) Vercel Workflows / Workflow SDK

| Fact | Value | Source (read 19 Dec 2026) |
|---|---|---|
| Package | `workflow` (npm); latest **5.13.0**; Next adapter `@workflow/next` 5.1.17 | `npm view workflow`, `npm view @workflow/next` |
| Next.js peer range | `@workflow/next` peerDependencies `"next": ">13"` | `npm view @workflow/next peerDependencies` |
| Official min Next version | **none stated**. The docs mention only a 16.1+ fix and 16.1+ deferred entries | https://workflow-sdk.dev/docs/getting-started/next ; https://www.mintlify.com/vercel/workflow/installation/next |
| Setup | `npm i workflow`, wrap config with `withWorkflow()` from `workflow/next`, exclude `.well-known/workflow/` from the middleware matcher. Start runs with `start()` from `workflow/api` | same |
| Bundlers | "configures both Turbopack and Webpack loaders" (Aria uses webpack) | mintlify page above |
| Authoring | `'use workflow'` / `'use step'` directives; sleep and hooks for external events/approvals | https://vercel.com/docs/workflows (last_updated 2026-12-16) |
| Infra | Vercel Functions run the code, Vercel Queues dispatch, managed persistence. "Vercel manages the infrastructure", so no separate account or keys | same |
| Region | 5.x pins a run to the region of the function that started it. 4.x runs always live in `iad1` | same |
| Pricing | Events **$0.02 / 1K**, Data Written $0.50/GB, Data Retained $0.50/GB-month (Pro on-demand). Functions billed at normal compute rates, Queues at Queues rates | https://vercel.com/docs/workflows/pricing (last_updated 2026-12-15) |
| Event count | Run = 3, each successful step = 3, each retry +1, each `sleep()` = 2, each hook ≥ 2 | same |
| Idle cost | "A suspended run doesn't invoke any functions … even for days or months" | same |
| Limits | Max run duration **no limit**; max sleep **no limit**; 25,000 events/run on the Node runtime (replay slows past 2,000); replay ≤ 240 s; payload ≤ 50 MB; step runtime = Vercel Functions limit (Aria: 300 s); hook token ≤ 255 bytes; Pro 500,000 requests/min | same |
| Locks | `experimental_lock(key, { concurrency, lease })`: lease 1 min–1 day, returns a fencing token | installed typings `@workflow/core/dist/lock.d.ts` (5.13.0) |
| Queues price | **unverified**. Not fetched this session | — |
| Run data access | Team owners can read decrypted run data | https://vercel.com/docs/workflows |

**Spike: proof on Aria's stack, not a doc claim.** This was a scratch app in `/tmp/wfspike`, not the repo. It used next **14.2.35**, react 18.2.0, workflow 5.13.0, webpack and `next.config.mjs`, with a workflow of the form `step → createHook('plan:'+id) raced against sleep('7d')` plus a route that does `start()` / `resumeHook()`.
- `next build` gave **BUILD_EXIT=0** and generated `/.well-known/workflow/v1/flow` and `/.well-known/workflow/v1/webhook/[token]`.
- `next start` → POST `{id:'p1'}` returned a `runId`. POST `{id:'p1', approve:true}` returned ok. The local-world DB then shows the run **`completed`** with 8 events: run_created, run_started, step_started, step_completed, hook_created, wait_created, hook_received, run_completed.
- **Warning seen:** Next 14 does not recognise `serverExternalPackages`, `turbopack` or `compiler.runAfterProductionCompile` from `withWorkflow`, and ignores them. The build and the run still worked. In the real repo this needs a check that nothing the SDK expects externalised breaks at runtime. Aria already uses `experimental.serverComponentsExternalPackages` (next.config.mjs:55).
- **Not proven:** the Vercel-hosted world (Queues and managed persistence) on Aria's project, composition with `withSentryConfig`, and Aria's own webpack aliases. Those are Phase 0 below.

### (b) Inngest (installed, not connected)

**Repo, read 19 Dec 2026:** `inngest` 4.14.0 is installed. There is one serve route, `src/app/api/inngest/route.ts` (maxDuration 300), and one client, `src/app/inngest/client.ts`, which reads `INNGEST_EVENT_KEY`. There is one function, `src/app/inngest/functions/scheduled-reports-daily.ts`, a cron at 20:00 UTC that runs in parallel with the Vercel dispatcher h20 and is idempotent via `last_sent_at`. The signing key comes from the `INNGEST_SIGNING_KEY` env.

**Live, 19 Dec 2026:** Vercel runtime logs for project `aria-saas-fot6` (production, last 72 h, query `/api/inngest`) returned **0 log lines**. That matches the index's M24 note that it is not connected. Caveat: I assumed fot6 is the production project because it was the most recently updated. Reading env-var names was blocked by permission, so whether the keys exist is **unverified**.

**To connect** (https://www.inngest.com/docs/deploy/vercel, stored copy 17 Dec 2026):
- The founder creates an Inngest account and installs the Inngest Vercel integration. That sets `INNGEST_SIGNING_KEY` and `INNGEST_EVENT_KEY` and syncs on every deploy. The manual alternative is to set the env vars and sync by UI or curl.
- If Deployment Protection is on, either disable it or set up "Protection Bypass for Automation" and put that secret into the integration.
- Set `INNGEST_SERVE_ORIGIN` if production uses a custom domain.
- This is a founder action: account creation and secrets are not allowed unattended.

**Pricing** (https://www.inngest.com/pricing?ref=footer, stored copy 17 Dec 2026):

| Plan | Price | Executions | Concurrent steps | History | Max run length (incl. sleeps and waits) |
|---|---|---|---|---|---|
| Free | $0 | 50k/mo. Pauses at quota, no overage | 5 | 24 h | **30 days** |
| Pro | from $99/mo | 1M/mo, then $50/1M | 100 (+$25 per 25) | 7 days | 90 days |
| Business | from $499/mo | — | 500 | 14 days | 366 days |

Each `step.run()` counts as an execution: a function with 5 steps uses 6.

**Concurrency keys** (https://www.inngest.com/docs/guides/concurrency, stored copy 17 Dec 2026): `concurrency: { limit, key: 'event.data.x', scope }`. Sleep and `waitForEvent` "do not use a slot while they wait". `step.waitForEvent` is in the installed 4.14.0 typings (`components/InngestStepTools.d.ts:227`).

### Cost at Aria's scale (inference from the prices above)

The dispatcher has 66 jobs across 22 hourly dispatchers (`grep -c "name:"` over `src/app/api/cron/dispatch/h*/route.ts`).

| | Vercel Workflows | Inngest |
|---|---|---|
| Dispatcher, one run per dispatcher and one step per job, per month | ≈ (22×3 + 66×3) × 30 ≈ 7,900 events ≈ **US$0.16** + function compute + Queues (unverified) | ≈ (22 + 66) × 30 ≈ 2,640 executions, inside the Free tier |
| One Works plan, 10 steps + 1 approval | ≈ 3 + 30 + 2 + 2 (sleep race) ≈ 37 events ≈ US$0.0007 | 11 executions |

Both are negligible next to model tokens at 6 businesses. Cost does not decide this. The plan limits, the account dependency and the history window do.

### (c) Fit against what Aria needs

| Need | Vercel Workflows | Inngest |
|---|---|---|
| Works plans that wait days for owner approval | Hook keyed `works:<planId>:<step>`, raced with `sleep()` for expiry. No run-length cap. Proven in the spike | `waitForEvent` with timeout. **Free plan caps the whole run at 30 days**, Pro at 90 |
| Undo windows (wait N hours, then commit or compensate) | `sleep()` + hook race. Zero compute while waiting | `step.sleep` / `waitForEvent`. Counts toward the run-length cap |
| Parallel lanes (C-I / M11P1) | `Promise.all` over steps or child workflows. Concurrency scales automatically | Parallel steps. **Free = 5 concurrent steps** across the account |
| Per-resource locks | `experimental_lock` with fencing token (**experimental**). Keep `run.ts`'s DB status claim as the source of truth | GA concurrency keys (`key: event.data.resourceId, limit: 1`). Stronger today |
| Retries | Automatic per step, with a `step_retrying` event | Automatic per step |
| h01–h23 fire-and-forget jobs | Each dispatcher calls `start()`. Each job becomes a step with its own 300 s budget and a run record | Same shape via cron functions. The existing function already does this |
| Setup | `npm i workflow` + config wrap. No account, no secrets | Account, integration, 2 secrets, protection bypass. Founder-only |
| Observability | Vercel dashboard → Workflows. Retention per plan | Inngest dashboard, 24 h on Free. Run outputs held by a second processor |
| Maturity on Next 14 | Not documented. Proven only locally (spike) | Already compiles in the repo (v4) |

**Why Workflows, despite Inngest being already written:** what blocks M24 today is a founder action on a second vendor. Workflows removes that action. The two needs that make Works valuable (multi-day approval waits and parallel lanes) hit the Inngest Free limits: the 30-day run cap and 5 concurrent steps. That means $99/mo or more before any real use. The one thing Inngest does better is per-resource locks, and Aria already has an atomic DB claim (`run.ts`: `.update({status:'running'}).eq('status','approved')`) to cover that.

**What would flip this decision:** Phase 0 fails on the hosted world, or the Sentry/webpack composition breaks the repo build. In either case, connect Inngest instead. The code is ready, and the only remaining step is the founder's account and integration.

## Migration sketch

**Phase 0 — repo spike (branch; does not ship to prod alone)**
- `package.json`: add `workflow` (pin to the exact version).
- `next.config.mjs`: `import { withWorkflow } from 'workflow/next'`, and wrap inside Sentry: `withSentryConfig(withWorkflow(nextConfig), sentryOptions)` (Sentry wrap is at line 185). Check that the existing `webpack` aliases and `experimental.serverComponentsExternalPackages` survive.
- `src/middleware.ts`: the matcher (line 315) is an explicit allow-list, so `/.well-known/workflow/*` should already be unmatched. Verify; no edit expected.
- The generated `src/app/.well-known/workflow/` ships its own `.gitignore`. Confirm it is not committed.
- `vercel.json` `src/app/api/**` maxDuration globs do not cover `.well-known`. Confirm the flow route's duration on deploy.
- Gate: `npx tsc --noEmit`, `npm run build` (BUILD_EXIT in log), vitest, then one preview deploy where a trivial workflow completes and appears in Vercel → Workflows.

**Phase 1 — first function: scheduled reports**
- New `src/workflows/scheduled-reports.ts`: `'use workflow'` calling a `'use step'` wrapper around the existing `runSendScheduledReports()` (`src/lib/reports/send-scheduled-reports.ts`). One implementation, no copy.
- The h20 dispatcher job calls `start()` instead of running inline. It returns the runId and keeps today's route as the fallback.
- Why this one first: it is idempotent by `last_sent_at`, already step-shaped (`src/app/inngest/functions/scheduled-reports-daily.ts`), and has no approval or money path.
- Proof: a run completes in the dashboard and the `last_sent_at` stamps appear once.

**Phase 2 — Aria Works**
- New `src/workflows/works-plan.ts`. Each auto-gated step from `src/lib/aria/works/run.ts` runs as a `'use step'`, reusing `runRead` and `executeAction` (no fourth copy).
- Gated steps (money, sending, authorisation) create a hook with token `works:<planId>:<stepIndex>`, raced against `sleep(expiry)`. Expiry leaves the step pending, which is today's behaviour.
- `src/app/api/aria/works/plan/[id]/approve/route.ts` keeps `approvePlan()`'s atomic claim, then calls `resumeHook()`. `.../run/route.ts` calls `start()`. The DB claim stays authoritative.
- PARK check: this touches authorisation flow wiring only, not who may approve. Keep the approve rules byte-identical.

**Phase 3 — dispatcher**
- `src/lib/cron/dispatch.ts` gains a workflow path. Each `hNN` starts a run and each job is a step (the step builds the `NextRequest` and calls the job's GET, then returns status and ms). The result is per-job retries and a run record in place of a `console.log`.

**Phase 4 — parallel lanes (M11P1)**
- Lanes become child workflows. Use `experimental_lock` only once it is GA; until then the per-plan DB claim stays.

**Inngest:** leave `src/app/api/inngest/route.ts`, `src/app/inngest/*` and the dependency in place and dormant. Removing them is a separate founder decision (RULE 0). Update M24 in `ARIA-MEGA-SPRINT-INDEX.md` to point here once the founder picks.

**Not done here:** no repo code, no env reads (blocked), no Queues pricing fetch, no hosted-world test.
