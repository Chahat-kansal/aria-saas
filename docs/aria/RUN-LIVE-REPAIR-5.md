# RUN-LIVE-REPAIR-5 — the till's defects (18 Dec 2026)

Three workers + follow-ups; live-schema checked; gated in one place. One push.

## URGENT — for the founder
**Any signed-in user can point their "active business" at another business.** The browser writes
`user_active_business`, and its RLS only checks `user_id` (live pg_policies, 18 Dec). `getBid` and
`verifyBusinessAccess` trusted that row, and about 300 route files read it inline. This sprint
fixes the two shared helpers in code (owner or POS-user only, fail closed — live data: all 5 rows
are owner rows, so no one loses access). **The ~300 inline copies are only closed by an RLS policy
change, which needs your approval** (SQL in the chat). 

## Fixed
- Receipt emails from the till now send (route takes the business from the session).
- Till screens that did nothing: menu "Set as default", product AI image, inventory adjust,
  outlet active/default toggles, surcharge delete (scoped + errors), commission "mark paid"
  (pointed at pos_commissions), modifier list, receipt designer size/colour, transfer variance
  reasons, modifier create (wrote two columns that do not exist), purchase-order lines from the
  suppliers page, supplier integrations list.
- Purchase orders: "Mark sent"/"Cancel" always failed (wrote a column pos_purchase_orders lacks).
- Split items: reassigning always dropped the item (missing NOT NULL business_id; delete ran first).
- 13 whole-body writes now allow-listed against live columns; customers can no longer set
  loyalty points/stamps through PATCH; cross-business references checked on price points,
  variations, variants, split reassign, IOU simplify.
- Void: stops before reversing loyalty or stock if the void did not save; stock returns to the
  sale's own outlet.
- Stock adjust: a failed read no longer overwrites real stock with the adjustment.
- ~20 unchecked errors.

## Gates
tsc 0 · vitest 2444/2444 (287 files) · eslint 0 · canon rail pass · every fix has a test that
went red on revert. Input wall 257 → 248.

## NOT verified
Nothing run in a browser or over HTTP; page fixes are checked statically.

## PARKED (founder)
- RLS on user_active_business (DDL, above).
- Commission rules: the page, both report routes and the table disagree on every field and on the
  allowed rule types — a money decision.
- /pos/modifiers page reads `modifier_group`/`available`, which pos_modifiers does not have.
- Customer groups cannot be created (`price_list_id` is not a live column).
- pos_customers PATCH still allows balance/credit-limit/merge columns — decide if they lock down.
- Stock movements tab (needs a read route over stock_movements), quote emails, outlet deletion,
  table cover counts, enterprise_policies are stored but never enforced, "Send PO" emails nothing.

## 19 Dec 2026 — RLS applied (founder approved: "Fix the security hole first")
Applied via Supabase MCP as migration `uab_rls_require_ownership`; committed byte-identical as
`supabase/migrations/20261219000001_uab_rls_require_ownership.sql`.
Verified live: pg_policies now uab_read / uab_insert (check) / uab_update (check) / uab_delete.
Proof, as a real `authenticated` user in a rolled-back block: switching to their OWN business
succeeded; pointing the row at ANOTHER business was blocked (`own_switch_ok=t
foreign_switch_blocked=t`). Nothing was written.
