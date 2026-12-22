# RUN — SPEED-1 (23 Dec 2026)

## SUMMARY — read this first

**Why everything is slow: the app runs in Washington, the database is in Sydney.** The brief said the
functions were in syd1. They are not. `region=syd1` in the runtime log is where the visitor's request
*entered* Vercel; the deployment itself (`dpl_7Qdgx1…`, get_deployment) says `regions: ["iad1"]`, and
Supabase's edge log shows the calls arriving from "Amazon … Northern Virginia", colo IAD.

| same endpoint, same day (`/auth/v1/user`, 22 Dec) | calls | p50 | p90 | of which Supabase's own work (p50) |
|---|---|---|---|---|
| from the functions (Virginia) | 305 | **697 ms** | 898 ms | 8 ms |
| from the middleware (Sydney) | 204 | **28 ms** | 475 ms | 6 ms |

A small GET makes 2–4 such trips one after another. That is the 1.5–2.9 s.

1. **`vercel.json` now pins `syd1`.** One line, own commit, revert = delete the line. It applies to every
   function, `/api/pos/sale` included (that code is untouched). Rates read 23 Dec from Vercel's pricing page:
   Sydney CPU $0.18/h vs $0.128, memory $0.0149/GB-h vs $0.0106 (about 41% more per unit); memory is billed
   while waiting, and the waits shrink. Calls to the AI provider may start slightly later from Sydney (not measured).
2. **Fewer waits in a row** on the routes every page open calls, and **no duplicate requests**.
3. **Nothing here is measured live.** Only a deploy can confirm it.

## BEFORE (production, 22 Dec 15:52–15:55 UTC, one user)

"Waits" = Supabase round trips one after another, counted in the code, sign-in check included.

| route | ms | waits before | waits after |
|---|---|---|---|
| voice/status | 1551 | 3 | 2 |
| badge-counts | 1551 / 1600 | 2 | 2 (sent once, not twice) |
| business-health-quick | 1618 / 1445 | 2 | 2 (once, not twice) |
| features/disabled | 2163 / 2199 | 3 | 2 (once, not twice) |
| dashboard/inbox | 3460 / 3233 | 5 | 3 (once, not twice) |
| aria/autonomy | 2533 | 4 | 3 |
| aria/opener | 2507 | 4–5 | 3 |
| memory/proposals | 2525–2827 | 4 | 3 |
| onboarding-tour | 2088 | 4 | 3 |
| ax-context | 7679 | 12+ | 5 or so (panel body: 3) |
| pos/timesheets | 2507 / 2990 / 1609 | 3 | 3 (two of the three calls now share one) |
| owner/jobs | 2094–2275 | 3 | 3 |
| staff/members | 4334 | 4 | 3 |
| page-insight | 11443 | long chain + a model call | context and lifecycle together |
| Ask spend gate | 1059–3060 (19 Dec) | 2 | 1 |

These counts are for an owner whose active business is their oldest; another active business adds one.
Database work is small: app queries in pg_stat_statements are mostly a few ms. Auth's user read is 0.3 ms.

## WHAT CHANGED

- **Which business?** `resolveOwnerBusinessId` and `getBid` read the active row and the oldest business
  together. If they match, that IS the ownership proof. If they differ, the old check still runs.
- **`ax-context`, `opener`, `inbox`, `onboarding-tour`, `features/disabled`, `suggestions`, `page-insight`,
  the spend gate, the dashboard layout:** independent reads start together. Same answers, same order.
- **Duplicates:** the sidebar is mounted twice (desktop + phone drawer), so four requests went out twice, and
  each copy started only after its twin finished: the phone's copy arrived last. `shareRequest` lets callers
  join a request that is still running and keeps nothing afterwards, so no figure is older than before.
- **Dashboard shell:** user → businesses → user → active business was four waits before anything drew; now two.
- **On Ask:** the hidden Brain panel no longer fetches; the two warm-up pings wait 10 s.

## CHECKED AND LEFT ALONE

- **Local token check instead of `getUser()`** — the project does sign with ES256, so it would work, but it is
  NOT as safe: a signed-out or banned user's token would pass until it expires. In Sydney the call is ~28 ms.
- **The two classifiers** already run in parallel (`understand()`); the spend gate before them stays before
  them on purpose, so a refused question costs nothing.
- **Indexes:** one draft, `ddl-pack/16_speed1_…sql`, ~45 ms on one read. The advisor also lists 511
  `auth_rls_initplan` and 915 overlapping-policy warnings; at today's row counts I have no timing showing they matter.

## NOT DONE / FOUND

- `dashboard/page.tsx` still makes three waits before its main block.
- **Found, not changed (authorisation):** in `dashboard/layout.tsx` the pending/rejected `redirect()` sits inside
  a `try/catch` that swallows everything. Next's `redirect()` works by throwing, so that guard probably never fires.
- `BusinessProvider`, the layout, `suggestions`, `page-insight` and the 10 s delay have no behaviour test of
  their own (the provider has a source check).

## AFTER DEPLOY — confirm

1. `get_deployment` → `regions: ["syd1"]`.
2. The same log lines: `voice/status ok … ms`. Two trips at ~28 ms p50 suggests well under 300 ms warm.
3. `[ask-aria] turn` → `stage_ms`: `admit_spend` should drop to tens of ms; `understand` is model time and may not.
4. `admit_pre` (Upstash) could go either way: that store's region was not checked.

AI cost: no new or changed model call, +$0.0000/business/day.

## GATES

| gate | exit | note |
|---|---|---|
| vitest (whole suite) | 0 | 636 files, 5,677 tests |
| eval:ask | 0 | floor held |
| canon rail | 0 | |
| eslint, changed files | 0 | |
| **tsc, whole repo** | **134 — NOT PASSED** | ran out of memory every time (earlier direct runs: 137); never reached a verdict |
| tsc, the 21 changed files + all they import | 0 | exported signatures did not change |

**Before pushing: run a full `tsc` on the merged tree somewhere with more memory.** The commits were made before
this gate, on the coordinator's instruction to commit finished phases.

Mutation checks: 12 fixes reverted one at a time, all 12 went red (region, both resolvers, panel, spend gate,
features, inbox, opener, tour, request sharing, sidebar wiring, clock write).
