# RUN — STALL-2 (2 Jan 2027, Claude in chat, branch `stall-2`)

**Asked for:** check the other chats, then carry on with the next mega sprint if safe. The sprint chat had batch four live, was idle, and named
"the cause of those stalls" as first for the next batch. Canopy (`preview-canopy`, `preview-canopy-design`) and the phone (`aria-phone`) were left alone.

## The cause (Supabase `edge_logs`, 31 Dec 14:47 to 1 Jan 14:47 UTC)
- **Not a hung connection, as STALL-1 supposed.** The database itself stops answering. From 14:12:31 UTC every read waited 9 to 13 seconds,
  including one-row reads of `businesses`. At 09:48 the API logged `PGRST003 Timed out acquiring connection from connection pool`.
- **The load is our own tests.** Of the ten worst minutes, nine fall at 09:43 to 09:53 or 10:46 to 10:50, with E2E runs on `main` going; the
  tenth is 14:14, during the E2E run against the live site. From 09:40 to 09:54 two E2E runs overlapped; the slowest read took 28 seconds.
- **The database is small:** 60 connections, 224 MB shared buffers. One dashboard page asks dozens of small questions.
- **Why 1:12 am showed "One moment":** sign-in had answered in 2.1 seconds. The page then waited on two reads that only add the trial label
  (`x-trial-expired`, `x-trial-days-left`), which nothing in `src` reads.

## Done
1. `briefFetch`: the trial label's reads share 2 seconds and never count as a slow sign-in check. The sign-in check, the second step (MFA) and the
   "One moment" page are unchanged. A page whose check fails is still never opened.
2. e2e-local and smoke take turns for one commit; the live-site run waits for both (up to 45 minutes, then runs anyway). No test was removed.

**Mutation check:** label put back on the patient fetch: 1 of 13 red (18 seconds). Restored: 13 green.

**Gates:** tsc 0 · vitest 10,265 of 10,265 · canon rail 0 · build 0 with `BENCH_BUILD=1` (the plain build ran out of memory here during its own type check, twice).
Not tried on the live site or with a real sign-in.

**Sweep:** other reads in middleware that wait the patient way: the till's trial check (`/pos/terminal`, `/api/pos/sale`) and the cashier check.
Both decide who may do what, so PARKED, not changed.

## Parked, for the founder
- **Till sale check.** `/api/pos/sale` can wait up to 18 seconds on the trial read when the database is full, then lets the sale through. Shorter wait = same
  outcome, sooner, but it is a money and permission path.
- **Database size**, or **a separate test database** (RELY-STAGING M72). Either removes the cause; this sprint only stops it holding the page and spreads the load.

## Not done
- The freeze itself can still happen: a single live-site run was enough at 14:12. API reads inside a page can still be slow then.
- The workflow changes are proven only as valid YAML; GitHub runs them for the first time after they reach `main`.
- Sign-in lookups are the busiest call (38,440 in 24 hours), then `businesses` (35,351) and `user_active_business` (27,313). Asking less often is its own sprint.

Cost: no LLM call added, +$0.0000/business/day. No database change.
