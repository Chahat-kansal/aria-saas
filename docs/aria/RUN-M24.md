# RUN-M24: jobs and plans that keep going (Vercel Workflows)

## SUMMARY (27 Dec 2026)

Branch `m24`, worktree `/home/claude/wt/m24`. Not pushed. No database change, no message sent, no model called. Phases 0 to 3 done, none parked.

**Three things to know**
1. **A plan you approve no longer needs your phone.** The steps run in Vercel Workflows, each with a time limit of its own. Who may approve, and which
   steps wait for you, did not change: the same rule and the same database claim decide.
2. **No job runs twice.** The same cron delivered twice, the same plan tapped twice and the same step delivered twice were each tried, in tests and
   against a real build. Of the 69 scheduled jobs, 9 may be tried again after a failure. The other 60 are tried once, as before.
3. **It has not run on Vercel yet.** Everything here was proven with the package's own file-based engine. If Vercel's engine cannot start, all of it
   falls back to how it works today and the log says so. The check to run on a preview is at the end of this file.

## 1 Jan 2027: this branch (`m24b`) leaves the hourly jobs out

Vercel's build was killed for memory, so the part of phase 3 that runs the hourly jobs in the engine was taken out. It is whole on branch `m24`
(`abfe6f7a`). Here the dispatchers are byte for byte those on `main`: each job runs once, inside the hour's 300 seconds. Phases 0 to 2 and the list
of which jobs may be tried again (`job-safety.ts`, read by nobody yet) are unchanged. What this file says about phase 3 below, and about hourly jobs
in the summary and the preview check (step 6, and "4 workflows", which is 3 here), describes `m24`. The generated workflow route is also left out of
Sentry's source map upload.

## How it hangs together

- `src/lib/durable/engine.ts` is the only place that starts a run. It answers *started*, *duplicate*, *unavailable* (do it the old way) or *unknown*.
  It waits up to 20 seconds for the run's first step to begin. If that does not happen it cancels the run and checks that nothing began, and only then
  says *unavailable*. On *unknown*, only work that is harmless when done twice is done.
- `src/workflows/` holds the four workflows. Each begins with `begin()`, which the engine never repeats and refuses to start in a cancelled run. The
  fallback rests on that.
- What a run is given and returns can be read in the Vercel dashboard, so it is ids, job names and counts. The cron secret is never handed over.
- `ARIA_DURABLE=off` in Vercel turns the engine off (takes a redeploy). `ARIA_DURABLE=local` lets a bench use the file-based one.

## Phase 0: the package

- `workflow` 5.13.2, pinned. 222 new entries in the lock file. The install also moves seven packages already there: `@vercel/functions` 3.6.1 → 3.13.0,
  `@vercel/oidc` 3.5.0 → 5.1.0 (used only by `@vercel/functions`; the app itself uses `waitUntil` from that one), and minor or patch moves of `acorn`,
  `enhanced-resolve`, `semver`, `watchpack` and `ws`.
- `next.config.mjs`: `withWorkflow` sits inside Sentry's wrap. Next 14 ignores the name it uses for "keep these out of the bundle", so the three
  packages are listed under the Next 14 name as well, and the three keys Next 14 does not know are dropped (they would only warn).
- The default export is now a function, so three tests that read the config as an object now call it. What they check is the same.
- The middleware does not match the engine's routes; a test holds that with Next's own matcher.
- The generated routes ignore themselves in git. `.swc` is added to `.gitignore`.
- The installed Inngest files are untouched.
- `/api/cron/durable-check` (cron secret required, on no schedule) starts a run that touches nothing, starts it again, and says what happened.

## Phase 1: the daily reports

- `/api/cron/send-scheduled-reports` hands them to a run named by the hour. One implementation, the same file as before.
- **Found and fixed: two runs at the same moment sent every report twice.** The row was stamped after the email, so the second run saw it as still due.
  Each report is now claimed on its row before its PDF is made. If it fails it is given back; if the machine dies it comes due again after half an hour.
  Resend also gets an `Idempotency-Key` per report per day (it keeps one for 24 hours, resend.com/docs, read 27 Dec 2026).
- The older Inngest copy, should it ever be connected, goes through the same claim.

## Phase 2: Aria Works

- `claimPlan` is the old claim, moved into a function of its own and not changed. The owner's request takes it, then hands the plan to the engine.
- `runPlanStep` is the old loop's body. Which steps wait for a person is now one function (`whyLeft`), used by the runner and by what the owner reads.
- **New: a step that changes something is claimed on its own row first**, using columns that exist. A second delivery of the same step does nothing.
  This also closes an older gap: a step the owner had already settled one by one could be done again by the plan.
- A step whose machine died half way is not done again. The report says "NOT KNOWN IF IT WENT THROUGH" instead of claiming it failed.
- Looking something up gets up to three goes. Changing something gets one.
- The request stays 20 seconds for the result. After that it answers with `running: true` (new fields only, so an old open tab still works), the card
  says "Aria is working on it. You can close this, it carries on." and follows the plan every 5 seconds. A plan still running when a chat is reopened
  is followed too.

## Phase 3: the hourly jobs

- Each dispatcher starts one run per hour, with one step per job in the same order. Its list of jobs and days did not change.
- Each job now has its own time limit. Before, up to ten jobs shared 300 seconds and the last ones paid for it.
- The engine runs the same handlers. A test holds the 23 dispatchers, the engine's list and the safety list together, so a new job cannot be forgotten.
- A job not started within 45 minutes is left for the next hour, so two hours' copies cannot overlap.
- If a machine dies in the middle, the job it was on is not run again and the jobs behind it still run. Today they are lost.
- The log line `[cron-dispatch:h20] {…}` is the same as before.
- **Seen, not changed:** five of the once-only jobs (`xero-sync`, `market-price-refresh`, `marketing-automations`, `daily-briefing-submit`,
  `hypothesis-engine-batch-submit`) wrap themselves in an older three-try helper. Read line by line, it only repeats an error thrown before the work
  starts, because each catches its own errors after that. Taking it away would be a downgrade.

## Proof

- **20 deliberate breaks, 20 turned tests red** (the claim, the token, the cancel, a gate removed, a job marked safe that is not, and so on).
- `scripts/durable-bench.mjs`: a real production build, real HTTP, a pretend database. It starts the same cron twice, taps the same
  plan twice, closes the "phone" after a second, lets a plan outlast the request, kills the server in the middle of a job that must not run twice, and
  runs once without the engine. All right. (Run in two goes on the same build: parts 1, 2, 3 and 5 on 27 Dec 00:08, part 4 at 01:02.)
- Gates on the finished tree: `tsc` 0 errors · `npm run build` BUILD_EXIT=0 · `vitest` 875 files, 9574 tests, all green.
  `similar.test.ts` ("scales sales to a year") fails between midnight and 1 am Melbourne time, on the code before this sprint too. Not touched.
- The gates ran once, on the finished tree, not before each commit: this box was shared with other builds. Each commit's own tests are in the commit.
- The flow route needs the same packages as the h20 dispatcher, so it is no bigger than a function that already ships.

## What only a real Vercel deploy can prove

1. That the project shows its system environment variables. Without `VERCEL_DEPLOYMENT_ID` there is no engine and everything falls back.
2. That Vercel's build for Next 14 picks up the generated `config.json`: the queue trigger and the long time limit. Next 14 is not named in the docs.
3. That Vercel's own queue and storage behave as the file-based ones do, and that a step may run past 300 seconds.
4. That the flow route is closed to the outside. Vercel's docs say a queue consumer "is not accessible from the outside world"; seen here only on paper.
5. That a report PDF prints from the flow route.

## The check, on a preview

**Do not call `/api/cron/dispatch/...` on a preview: if it shares the live database, those are the real jobs.** `durable-check` touches nothing.

1. Vercel → the project → Settings → Environment Variables: "Enable access to System Environment Variables" is on, and `CRON_SECRET` has a value for
   Preview.
2. Push the branch and wait for the preview to be ready. In the build log: `Compiled workflows in … (4 workflows)`.
3. `curl -H "Authorization: Bearer $CRON_SECRET" https://<preview>/api/cron/durable-check`. If Deployment Protection is on, add
   `-H "x-vercel-protection-bypass: <the project's bypass secret>"`.
   - Good: `"ok": true`, `first.state` "started", `second.state` "duplicate", and a time in `result.at`.
   - Not good: `first.reason` says why. The app then works exactly as it does today.
4. Vercel → the project → Workflows: `durableCheckWorkflow`, completed, two steps.
5. `curl -i -X POST https://<preview>/.well-known/workflow/v1/flow` must not be answered by the app (expect 404 or 403).
6. After it is live, look at the first full hour: Workflows shows `cronDispatchWorkflow`, and the logs have one `[cron-dispatch:hNN]` line for that
   hour. A line `[durable] … unavailable` means it fell back.
7. On the Sip test business, approve a small plan in Ask Aria and close the phone at once. Open the chat again: the plan is finished, with its report.

## The 69 scheduled jobs

### May be tried again (9)

| job | why |
|---|---|
| send-scheduled-reports | only hands the reports to a run of their own, named by the hour; each report is claimed on its row before it is sent |
| leave-accrual | works out what the balance should be and writes that number; a second run finds it already right |
| rfm-daily | writes each customer’s score over the old one, keyed by customer |
| industry-benchmarks | writes over the same row for the same industry, metric and date |
| expire-checkout-carts | one update that only touches finished carts past their time; a second run finds none |
| notify-ready | one update that archives orders cancelled a day ago; tells nobody anything, despite its name |
| purge-incognito | removes private chats and files already past their date; a second run finds them gone |
| decision-expiry-sweep | one update that only touches pending decisions past their date, and it fails before it has touched any |
| sync-engagement | reads likes and reach from the platforms and writes the current numbers over the old ones |

### Tried once, never again (60)

| job | why |
|---|---|
| booking-reminders | texts and emails guests; the row is marked only after the message has gone |
| send-scheduled-campaigns | sends campaign texts; the rows are marked sent in one go at the end |
| mark-overdue | emails overdue, due-soon and final notices about invoices |
| invoices-recurring | creates an invoice and emails it; the next date is moved on only afterwards |
| trial-warnings | emails the owner and keeps no record that it did |
| loyalty-birthday | gives points and sends a message |
| loyalty-winback | gives points and sends a message |
| reputation-requests | texts customers asking for a review |
| labour-optimisation | texts staff |
| waste-noon-check | the waste agent can text and can create a promotion |
| waste-prep-guide | the waste agent can text, and adds a prediction row each time |
| waste-reconcile | the waste agent can text and writes the day’s waste |
| sync-reviews | emails about new reviews and calls the weekly digest |
| weekly-report | emails the weekly report |
| reconciliation | emails, and adds a row for each odd expense it finds |
| proactive-tick | messages owners and starts inbox automations; it comes round again next hour anyway |
| decision-notify-sweep | sends push messages to owners |
| aria-intelligence | emails reports and pays for model calls |
| aria-health-monitor | raises alerts and support tickets |
| ai-failover-alert-check | sends an alert, and marks it only afterwards |
| silent-blank-check | sends an alert and keeps no record that it did |
| invoice-chase | texts and emails customers about overdue invoices (added 1 Jan 2027, M109) |
| timed-prices | changes shelf prices; it has its own schedule every five minutes, which is the retry |
| price-schedules | changes shelf prices and adds a note about it each time |
| loyalty-expiry | takes points off customers and writes the ledger in a second step |
| xero-auto-sync | posts a journal to Xero; a second one would be a second entry in the books |
| xero-sync | queues the day’s figures for Xero |
| timesheet-auto-approve | approves hours that become pay |
| market-price-refresh | pays for a search per product, and clears each product’s prices before writing new ones |
| bas-monitor | raises a decision for the owner about tax |
| inventory-financing | adds an offer row each time |
| daily-briefing-submit | submits a paid batch; a second run would submit a second one |
| daily-briefing-poll | writes a cost row for each result before the batch is closed |
| hypothesis-engine-batch-submit | submits a paid batch; a second run would submit a second one |
| hypothesis-engine-batch-poll | writes a cost row and new ideas before the batch is closed |
| council-session | holds a paid model session and adds its proposals |
| standing-jobs-scan | marks a job as run and then runs it, with a model; a second run could not finish the first |
| reliability-eval | pays for a set of test questions |
| memory-extract | pays a model to read conversations and adds what it learned |
| causal-analysis | pays a model and adds a memory row |
| pattern-memory | adds a memory row and retires the old one in a second step |
| outcome-check | pays a model and raises new decisions |
| aria-brain | pays a model and can push a message to the owner |
| parcel-insights | pays a model for each parcel |
| aeo-weekly | pays a model, adds a snapshot and raises a decision |
| nightly-sync | calls a dozen other routes, some of which pay a model or publish a post |
| publish-scheduled | publishes posts to social media |
| marketing-automations | creates campaigns and their recipient lists |
| customer-acquisition | adds pieces of content each time |
| supplier-negotiation | adds a draft each time |
| menu-engineering | changes products and adds an action row each time |
| signal-engine | raises signals and decisions; not proven harmless when repeated |
| customer-scoring | adds win-back suggestions as well as scores |
| competitor-monitor | adds a snapshot and an alert each time |
| seo-crawl | adds a crawl with all its pages and issues each time |
| seo-keyword-check | adds a history row each time |
| seo-verify-fixes | adds its note to the end of the issue’s text each time |
| kiosk-token-rotate | makes a new kiosk code each time |
| parcel-sync | raises actions about parcels; not proven harmless when repeated |
| roster-patterns | adds draft shifts, person by person; a half-done week is left for tomorrow’s run rather than guessed at |
| data-exports | builds large files; an export left half built is picked up by its own rule after 15 minutes |
