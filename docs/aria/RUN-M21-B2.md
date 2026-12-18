# RUN-M21-B2 — ZOD-BOUNDARY, batch 2: the rest of `api/aria` (run of 18 Dec 2026)

## Summary — for someone who has been away

- **One phase, done. 94 more routes read their body through a schema. 591 of 698 remain.**
- Done by four parallel workers on separate file lists, then reviewed and gated in one place.
- **One push** for the batch (RULE 21).

The three things to know:

1. **94 `api/aria` routes now refuse a wrong-typed body with a 400.** Every body the app really
   sends still passes: each schema was written from the handler and from the in-repo callers,
   all fields accept "missing" and `null`, unknown fields pass through, and each handler keeps
   its own messages.
2. **15 `api/aria` routes were deliberately left alone** (list below). Five of them send SMS to
   customers or are reachable from the installed apps — those wait for a batch with you present.
3. **The workers found six things that look broken today and are NOT caused by this work.**
   None was touched. They are listed under "Discovered" and need checking.

## PHASE 1 — the batch

- files: 94 route files under `src/app/api/aria/`, `route-input-grandfather.json` (685 → 591),
  `route-input-rule.test.ts` (ceiling 591).
- review, on top of the workers' own reports:
  - an automatic pass over every changed file: no raw read left, every schema is pass-through,
    no refinements / transforms / `as any`, every non-nullish field listed and read by hand.
  - five changes made after review:
    - `supplier-margin-intelligence` — the rows had been given required fields; one odd row would
      have refused a whole import. Now only "it is a list" is checked, as before.
    - `explain-metric` — an unreadable body used to get an empty explanation and no model call;
      the first version would have gone on to make the call. Old behaviour restored.
    - `pos-suggestions` (the till) — ids accepted as string or number.
    - `talk`, `staff-talk` — put back untouched: the floating panel is mounted in the root layout,
      so these are reachable from the installed apps.
    - `auto-review`, `review-request`, `marketing-campaigns` — put back untouched: each sends SMS
      to customers and has no in-repo caller, so the body cannot be proven.
- consumer test (RULE 20): every migrated route's callers are inside this repo and none is under
  the installed-app folders. Status codes change only for bodies no caller sends.
- sweep: 109 `api/aria` routes were on the list; 94 moved, 15 left, 0 unaccounted for.
- mutation: a raw `req.json()` added back to a migrated route (`sale-insight`) → the wall goes
  red (1 test); restored → green.
- gates: tsc 0 (whole repo, in one place — see "Discovered" on why not in the workers) ·
  vitest 2001/2001 (159 files) · eslint 0 on the 94 files · build: Vercel deploy after the push.
- LLM cost (RULE 11): no call added or changed. $0.00/business/day.

## Left on the list in `api/aria` (15), and why

| route | why |
|---|---|
| `talk`, `staff-talk` | reachable from the installed apps through the root-layout panel |
| `auto-review`, `review-request`, `marketing-campaigns` | send SMS to customers; no in-repo caller |
| `autopilot` | a PATCH with no body means "approve" — neither helper keeps that |
| `command`, `upload`, `process-user-task` | each answers a bad body with its own specific reply |
| `competitor-prices/auto-adjust` | a price-changing route with no in-repo caller |
| `compliance`, `generate-quote` | spread the whole body into a write — the fields cannot be listed |
| `daily-narrative`, `pos-end-of-day/email` | read a free-form object several levels deep |
| `price-intelligence` | no caller; would need an unguarded cast |

## Not done

- Not clicked through in the logged-in app. No route in this batch was exercised over HTTP; the
  evidence is type-check, the unit suite, the wall, and reading each diff.
- 591 routes remain (largest: `pos` 205, then `warehouse` 34, `staff` 32, `community` 27, `loyalty` 23).
- `npm run check:live` not run (no keys in this workspace).

## Discovered — reported by the workers, NOT yet verified, NOT touched

1. Scheduling a deliverable from the "Made for you" room and the classic Ask page sends `label`;
   `aria/intelligence/schedules` requires `name` and answers 400. If true, that button fails today.
2. `cron/nightly-sync` calls `aria/social-suggest` with a body but no `method: 'POST'` — a GET with
   a body. If true, the nightly social suggestions never run.
3. The Morning Command Centre refresh sends `force_refresh`; `aria/business-brain` reads `refresh`.
   If true, the refresh button never bypasses the cache.
4. `dashboard/customers` calls GET `aria/customer-intel`; the route only exports POST.
5. `dashboard/autopilot` saves an outcome note and revenue with a PATCH; the handler reads only
   `status`, so both are dropped.
6. `aria/draft-review-reply` reads and writes `reviews.response`; RULE 6 names
   `google_reviews.has_reply`. No in-repo caller.

Also: a whole-repo type check on a cold cache runs out of memory at a 3 GB heap in this workspace,
and two at once trip the kernel's memory killer. Workers must type-check a scoped config (their
files plus imports); the whole-repo check is run once, by the lead, with the warm cache.
