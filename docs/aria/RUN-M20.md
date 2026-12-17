# RUN — M20 EXECUTOR-FIX · 18 Dec 2026

## One-screen summary (written for someone who has been away)

**Phases done: 3 · parked: 0 · commits: `f34c35a`, `c976493` + this log · one push.**

The three things you most need to know:

1. **Aria can no longer change products nobody named.** Asked to adjust stock with no product, she used to adjust the first ten products in the catalogue and say "Done — 10 changes". Asked for a bulk change with no category or brand, she changed every product, and a venue with twenty or fewer got no confirmation step at all. Now: no product named → nothing changes; no filter → she says "this would change ALL N products" and waits for a confirm.
2. **The Approve button was telling owners "approved" when nothing had happened.** Any refused or failed action came back to the card looking like a success. Fixed on the server, so even a phone running an older copy of the app now shows the real reason.
3. **A confirm now means what it says.** The count the owner confirms is the true number of matching products, not the first 500. If more match than one action can change, nothing is changed and she says so, instead of quietly changing 500 of 800.

**What you will notice:** an "all products" request on a small catalogue now asks for a confirm first. That is one extra tap, on purpose.

---

## Preflight — the code against the plan row

Plan row M20: *"the mass-write threshold (20) checked on resolved count **before** the limit; an unfiltered target query is a schema error (Zod at the boundary), not a first-ten default; every action names its targets or refuses."*

| Claim in the row | What the code showed |
|---|---|
| threshold checked after the limit | True. `massBlock(targets.length)` ran after `.limit(500)` in three places. |
| first-ten default | True, and only half-fixed: `works/capabilities.ts` refuses it for the Works runner, but the Ask Aria path calls the executor directly. |
| unfiltered = schema error | Not implemented anywhere in the executor. Zod was installed and unused in `src/lib/aria`. |
| *(not in the row)* | The Approve route reported failures as successes and cleared the pending action on a confirm request. Found while sweeping the executor's three callers. |

Tables touched: none written by this sprint's code paths beyond what the executor already wrote. No schema needed. `aria_actions` has no priority CHECK (checked 18 Dec), so the executor's own `'high' | 'medium'` there is fine.

**Decision under the standing table (the code wins, scope adjusted):** the row says an unfiltered query is "a schema error". Refusing outright would have removed a working capability — "put all prices up 5%" (RULE 0). So an unfiltered **bulk** action asks for an explicit confirm and then runs exactly as before; only `adjust_stock`, which is defined as acting on one product, refuses.

---

## PHASE 1 — every action names its targets or refuses
- **files changed:** `src/lib/aria/ask/action-targets.ts` (new, +134) · `action-targets.test.ts` (new, +232) · `action-executor.ts` (+38 −15)
- **what:**
  - `checkTargets` — does the payload say which rows? `adjust_stock` with no product → refused before any query. The three bulk actions with no category / brand / list → flagged unfiltered.
  - `massDecision` — decided on the database's exact count (`select(…, { count: 'exact' })`), not the fetched rows: over the fetch limit → refused, not truncated; unfiltered → confirm at any size; over 20 → confirm, as before.
  - `validateActionPayload` (Zod, after the executor's existing normalisation) — refuses an unknown `adjust_type` (it used to **subtract**), an unknown `price_change_type` (changed nothing, reported success), an absent or non-numeric `quantity` / `threshold` (wrote 0 or NaN).
  - `mark_products` and `set_low_stock_threshold` no longer discard their read error (RULE 7).
- **sibling sweep:** 3 callers of `executeAction` (`api/aria/ask/action`, `strategies/pending-action.ts`, `works/run.ts`); all already handle `ok: false`. `.limit(10)` elsewhere in `aria/ask`: 4 hits, all reads. 0 further write paths with the defect.
- **mutation checks:** (a) target refusal removed → 1 red — the executor adjusts ten products, the measured defect; (b) mass check back on fetched rows → 1 red; (c) unfiltered clause removed → 3 red. Restored → 22 green.
- **gates:** tsc 0 · vitest 1976/1976 (156 files) · eslint 0 · build not run locally (RUN-BUILD-MEM-1)
- **commit:** `f34c35a`
- **NOT done, and why:** `adjust_stock` with a name that matches 2–10 products still adjusts **all** of them, though the action is described as "ONE product". Changing that alters what an owner gets for "add 5 to milk"; it needs his call. Listed under Discovered.

## PHASE 2 — the Approve card cannot show "approved" for an action that did not run
- **files changed:** `src/lib/aria/ask/settle-confirmed-action.ts` (new, +68) · its test (new, +93) · `src/app/api/aria/ask/action/route.ts` (+4 −6)
- **what:** on a confirm request the pending action is kept staged **with** `confirm_mass` (as the chat path already does), otherwise cleared; when the action did not run the body gains a top-level `error` (and `needs_confirm`).
- **consumer test (RULE 20):** the only consumer of `intent: 'confirm'` on this route is `ProposalCard.tsx`, in this repo; it already reads `data.error`. `execution_result` and `status` are unchanged; the two new fields are additive and appear only when the action did not run. Proceeds.
- **sibling sweep:** the classic page confirms through `/api/aria/ask` (the chat path), which already re-stages; it uses this route only for `cancel`. 0 other consumers.
- **mutation check:** `error` removed from the failure branch → 2 red. Restored → 5 green.
- **gates:** as phase 1 (run on the tree holding both phases)
- **commit:** `c976493`
- **NOT done, and why:** not clicked through in the logged-in app — no session in this workspace. Please approve one small action from the card and one "all products" request, and check the card shows the confirm message.

## PHASE 3 — records
- this log · index row M20 marked done.

---

## Discovered — changes a later sprint
- **`adjust_stock` by name adjusts every match up to ten.** "Add 5 to milk" adds 5 to every product with "milk" in its name. Needs a decision: refuse when more than one matches, or ask which.
- **The Works runner does not re-stage a confirm request.** A step that comes back `requires_mass_confirm` simply fails with the "reply confirm" text; nothing can confirm it. Same shape as the card defect fixed here; belongs with M43–M46.
- **`ProposalCard` still judges success by "HTTP 200 and no `error`"**, not by `execution_result.ok`. The server now always sets `error` on a failure, so it is correct today; reading `execution_result.ok` in the card would make it robust.
- **The executor writes prices with `Math.max(costPrice, newPrice)`** using `cost_price`, and 73 of 106 products carry a made-up cost (`price × 0.4`, index P1). A price cut is silently floored at a fabricated number. Belongs with P1 KILL-FAKE-COSTS.
