# RUN-M21 — ZOD-BOUNDARY (run of 18 Dec 2026)

> Summary block is filled in at the end of the run. Phases are logged below as they land.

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
