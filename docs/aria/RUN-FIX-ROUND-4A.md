# RUN-FIX-ROUND-4A — TRUTH + ASK + DATA slice of the third phone audit

Branch `fix-round-4a` from `main` @ `6e40788`. Input: `Phone audit third pass.md` (20 Dec 2026).
Not pushed (coordinator merges). No DDL. Another agent owns UI/layout/business-type wording.

## SUMMARY

_(filled in at the end of the run)_

## AUDIT ROW → OUTCOME

| audit row | outcome | phase |
|---|---|---|
| T1 Marketing "no marketing in 60 days" on a 7-day account | _pending_ | P1 |

---

## PHASE 1 — observed window + account age in every page-insight prompt (T1)

**Live facts read first (read-only SQL, project nxfzippunqvqsvkmwtjv):** the audited business
`324375ca-…` "My Business" was created `2026-12-13 04:40 UTC`, timezone `Australia/Melbourne`,
`industry` null, `plan='starter'`, `subscription_status='trial'`, `weekly_revenue_target='0'`.
Audit at 20 Dec 03:01 UTC → account age 7 days in the venue calendar.

**Root cause.** The marketing branch built `Last 60d: 0 campaigns…` and nothing in the prompt said
the account had existed for 7 of those 60 days. `getBusinessContext` carries no lifecycle/age fact
(grep: 0 hits for `lifecycle|stage_fact|days_since` in get-business-context.ts / get-system-prompt.ts).

**Changes**
- NEW `src/lib/aria/insight-window.ts` — `accountAgeDays()` (venue calendar, null when unknown),
  `observedWindow(windowDays, ageDays)` = min(age, window) with an honest label, `accountAgeFact()`,
  `marketingEmptyVerdict()`.
- `src/app/api/aria/page-insight/route.ts`
  - ownership query also reads `created_at`; the system prompt gains `ACCOUNT AGE (fact)` and
    `LIFECYCLE (fact)` (from the existing `getBusinessLifecycle` — not a fourth helper). A failed
    lifecycle read is logged and the line omitted, never guessed.
  - every fixed-window context goes through `W(n)`: variance, profit-leaks, pos/terminal,
    cash-flow, orders, stocktake, suppliers, parcel-tracking, delivery, bookings, invoices, quotes,
    shift-reports, missed-demand, slow-day, marketing. Winback / loyalty / customers (60+-day
    lapse claims) say explicitly that on a younger account any such date can only be imported.
  - cash-flow divided 30-day revenue by a fixed 30; it now divides by the observed days (a 7-day
    account's A$/day was understated ~4×).
  - marketing reads the real customer count (`pos_customers`, `deleted_at is null`, error checked);
    0 campaigns AND 0 customers → deterministic plain statement, no model call, link to Customers.
- `scripts/ai-cost-model.json` — delta entry `fix_round_4a_page_insight_facts`.

**Sibling sweep.** `grep "Last \d+d|last 30 days|60d|30d"` in the route: 17 fixed-window contexts
found, 17 routed through `W()` or annotated (3 lapse claims). Other insight routes
(`booking-insights`, `customer-insight`, `first-insight`, `insights`, `inventory-insight`,
`pos-insight`, `product-insights`, `sale-insight`, `staff-visa-insight`, `supplier-insights`,
`widget-insights`) are separate routes, not "Aria says" page-insight contexts — listed, not changed.

**Mutation check.** (a) route restored to `main` → 3 of 12 tests red (hard-coded `Last 30d` found,
fact not wired, marketing not short-circuited). (b) `observedWindow` min() removed → 2 red.
Both restored → 12/12 green.

**Gates.** tsc 0 (first attempt OOM-killed, exit 137, while another worktree was building; retry 0) ·
vitest 495 files / 4154 tests green · eslint (changed files) 0 · canon rail pass ·
cost model: AI as-is $1.2003/biz/day (delta for this phase $0.0011–0.0042/biz/day, mid $0.0021).
`npm run build`: not run per phase (memory shared with other agents' builds) — run once on the final tree, see end.

**NOT done.** The other insight routes above. Live rendered output not exercised: no `.env.local`
in this sandbox, so the route was not called against the real model — proven by unit tests on the
pure helpers and pinned source checks only.

Commit: `c33a271`.

---

## PHASE 2 — no raw markdown on any insight card or in its Ask link (T2)

**Root cause.** `callClaude` in page-insight returned the model text verbatim; the Customers answer
came back as `**…**`. AriaSays printed it as text, and `insightAction()` copied it (asterisks and
`\n\n`) into the `?q=` of "Ask Aria what to do →".

**Changes** — strip at the source AND at every renderer (the card caches answers for an hour in
sessionStorage, so a pre-fix cached answer would otherwise still print raw):
- `page-insight/route.ts` — `callClaude` returns `stripMarkdownToPlainText(...)` (existing helper in
  `markdown-lite.ts`; no new helper).
- `AriaSays.tsx`, `AriaAwarenessBar.tsx`, `POSAriaInsight.tsx` (page-insight consumers),
  `SaleDetailDrawer.tsx` (sale-insight), `app/pos/dashboard/page.tsx` (pos-insight) — render through
  `stripMarkdownToPlainText`.
- `lib/ui/insight-link.ts` — the Ask question is one plain line.

**Sibling sweep.** JSX rendering an insight string raw: `grep "{(…)?insight}"` over components/app
→ 5 hits outside warehouse (parked) — all 5 fixed. `FirstInsightBanner` already used
`markdownToPlainLines` (0 change). `app/dashboard/warehouse/suppliers` — parked vertical, not touched.

**Mutation check.** Reverting each of insight-link.ts / AriaSays.tsx / route.ts to `main` turns 1 test
red each (3 of 3 mutations caught).

**Gates.** tsc 0 · vitest 496 / 4162 green · eslint changed 0 · canon pass.

**NOT done.** Not seen in a browser (no session in this sandbox). The phone check: open
/dashboard/customers and confirm the card and the Ask link have no `**`.
