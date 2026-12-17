# RUN-M21 — ZOD-BOUNDARY (run of 18 Dec 2026)

## Summary — for someone who has been away

- **Phases done: 3. Parked: 0. Not started: the rest of the migration (685 routes).**
- **Commits:** `d57da53` (the wall) · `1f9ffc6` (the helpers) · `3203ef8` (first 13 routes) · this log.
- **One push**, at the end of the run (RULE 21).

The three things to know:

1. **New routes can no longer read a request body without a schema.** The check runs on every
   push. 685 older routes are on a list that can only get shorter.
2. **The Ask Aria turn, the Approve card, thread rename/pin/delete, and the Works plan routes now
   refuse a wrong-typed body with a 400** instead of crashing or silently ignoring it. Every body
   the app really sends still passes — each schema was checked against the callers.
3. **The run stopped early because the plan's 5-hour usage limit ran out**, not because a phase
   failed. Four parallel workers had been started on the next 109 `api/aria` routes; all four
   stopped before changing a file. That batch is the next run.

### Not done, and why

- 685 body-reading routes not yet migrated (next batches: the rest of `api/aria`, then by directory).
- Query strings (414 routes) and form data (25 routes) are outside the wall. Not started.
- Routes called by the installed apps (inventory staff app, customer app, community, staff portal)
  are deliberately left for a batch with a human present: a phone running last week's code is an
  outside consumer (RULE 20 consumer test).
- Not clicked through in the logged-in app. Verified by unit tests through the real route modules
  and by type-check; `next build` cannot run in this workspace, so the Vercel deploy is the build check.
- `npm run check:live` not run (no keys in this workspace).

### Discovered

- `src/lib/aria/notice-context.test.ts` asserted a TypeScript annotation in the turn route's source.
  Tests that match source text break when the text moves, even when behaviour is unchanged. One
  assertion was rewritten (reason is in the file).
- 297 of the 698 routes read `req.json().catch(() => ({}))` — the body is optional. Any later batch
  must use `validateOptionalBody` for those or it will turn an empty POST into a 400.
- Every caller sends `conversation_id: null` on a new thread. "Optional" is the wrong default for
  this codebase; "nullish" is the right one. Written into `validate.ts` as the house rule.

## Preflight (code wins over the index)

| the index said | what the code says (counted 18 Dec) |
|---|---|
| "16 of 1,209" routes use Zod | 1,212 route files; 16 import Zod; all 16 already go through `src/lib/api/validate.ts` (`validateBody`). The helper existed. |
| "every route input" | 698 route files read a JSON body directly (`req.json()`), 297 of them with `.catch(...)` (body optional). 414 read the query string. 25 read multipart form data. |
| "Guard: a route without a parsed schema fails lint" | No lint rule existed. Built as a full-file sweep in the unit suite instead — the pre-push hook already runs the unit suite, so the wall is live without touching the hook. |

Scope taken for this run: JSON bodies. Query strings and form data are NOT covered by the wall
and are listed under "not done".

No table is touched by this sprint. No LLM call is added or changed (RULE 11: $0.00/business/day).

## PHASE 1 — the wall

- files: `src/lib/api/route-input-rule.ts` (new), `src/lib/api/route-input-rule.test.ts` (new),
  `src/lib/api/route-input-grandfather.json` (new, 698 paths)
- what it does: every `src/app/api/**/route.ts` is scanned on every push. A route that reads
  `req.json()` / `request.json()` directly fails unless it is on the grandfather list. The list
  can only shrink: a listed route that has been migrated or deleted fails the sweep until it is
  removed, and the list may not exceed a ceiling recorded in the test.
- sweep: 1,212 routes scanned, 698 raw reads. One of the 16 already-validated routes
  (`pos/products`) still reads a raw body in another handler, so it is on the list.
- mutation: added `await req.json()` to `customers/route.ts` (not on the list) → 1 test red;
  restored → 7 green.
- gates: tsc 0 · vitest 1992/1992 (158 files) · eslint 0 · build: not runnable in this workspace,
  checked on the Vercel deploy after the push.

## PHASE 2 — the helpers

- files: `src/lib/api/validate.ts` (+65, additive; `validateBody` unchanged),
  `src/lib/api/validate.test.ts` (new, 9 tests)
- added: `validateOptionalBody` (for the 297 routes whose body is optional — a missing or
  unparseable body is `{}`, as before), `validateInput` (a value already read), and four wide
  primitives (`zId`, `zNumeric`, `zFlag`, `zJsonObject`) plus the house rule for writing a route
  schema, written into the file where the next person will read it.
- sweep: searched `src/lib` for an existing parse helper — only `validate.ts`. Nothing duplicated.
- mutation: null check removed → 1 red; `validateInput` made to skip the parse → 4 red;
  restored → 9 green.
- gates: as phase 1 (one run over both phases' files; the two phases share no file).

## PHASE 3 — the first batch: the Ask Aria action surface (13 routes)

- routes moved onto a schema: `aria/ask` (the turn itself), `aria/ask/action`, `aria/ask/rollback`,
  `aria/ask/escalate`, `aria/ask/export`, `aria/ask/delete`, `aria/ask/thread`, `aria/actions`,
  `aria/actions/[id]`, `aria/actions/[id]/outcome`, `aria/works/plan`, `…/approve`, `…/run`.
- how each schema was written: read the handler, then read every in-repo caller's `fetch` body.
  Fields are nullish, not optional — callers send `conversation_id: null` on the first message of
  a thread, and a schema that said "optional string" would have refused every new conversation.
  Unknown keys pass through. Each handler keeps its own missing-field messages.
- the turn route builds no response of its own (WALL 9): a body that does not match becomes an
  empty turn and the existing bad-request gate answers 400 through the one exit. The refused field
  NAMES are logged; content never is. `parseBody` (response-free) was added to `validate.ts` for this.
- consumer test (RULE 20): every caller of these 13 routes is inside this repo
  (dashboard, /ax, POS Ask page, floating panel). None is called by the inventory staff app or the
  customer app. Status codes change only for bodies no in-repo caller sends
  (not JSON → 400 instead of 500; a wrong-typed field → 400 instead of being silently ignored).
- files: 13 route files, `validate.ts` (+20), `route-input-grandfather.json` (698 → 685),
  `route-input-rule.test.ts` (ceiling 685), `src/app/api/aria/ask/turn-body.test.ts` (new, 9 tests),
  `src/lib/aria/notice-context.test.ts` (1 assertion rewritten, reason written in the file: it
  matched the old TypeScript annotation; it now matches the schema that replaced it).
- sweep: after the batch, `readsRawBody` finds 0 raw reads in the 13 files; 685 remain repo-wide.
- mutation: `conversation_id` narrowed to `.optional()` → 2 red; the raw read put back in
  `ask/thread` → 2 red (the behaviour test and the wall's stale-list check); restored → green.
- gates: tsc 0 · vitest 2001/2001 (159 files) · eslint 0 · one-exit guard pass (38 files).
