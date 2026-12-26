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
  `@vercel/oidc` 3.5.0 → 5.1.0, `acorn`, `enhanced-resolve`, `semver`, `watchpack`, `ws` (all minor or patch).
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

