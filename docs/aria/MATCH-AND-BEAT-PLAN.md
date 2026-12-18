# MATCH-AND-BEAT — every rival's strongest point, rebuilt on Aria's ledger

*Plan only, 19 Dec 2026. No product code. Founder, 19 Dec: "All the research you did and found their strongest points — add all that in Aria on an advanced level, not basic, to match them." His standing rule applies to every row: **never copy the feature. Take the mechanic and change the recipe** so it only works because Aria sees POS + stock + roster + guests + money together.*

*Sources: `/home/claude/reports/Standout tools in serious demand.md` (19 Dec), `/home/claude/reports/Aria beyond the frontier.md` (19 Dec), the four research notes behind them. Evidence lines below are the reports' figures, not re-fetched. Preflight = repo grep at `864103d` on 19 Dec plus column lists from `src/types/database.types.ts`. **The live database was NOT queried for this plan.** Each sprint's own preflight re-checks against production (RULE 10, RULE 16 #3).*

---

## ONE SCREEN

**25 MB rows: 23 build sprints + 2 decision-only rows.** 15 can start now with no founder decision (some carry one parked phase). 8 cannot start until he answers. Nothing here is sequenced around a launch date.

**The first five to run (all buildable now, all read/propose-only, no DDL):**

| # | Sprint | Steals from | Why first |
|---|---|---|---|
| MB1 | **PRICED-ROSTER** | Deputy (its own help pages say it can't optimise on sales or labour cost) · Toast (41% fewer overtime hours) · Employment Hero (award check) | The clearest documented gap a rival admits to. `labour-optimisation-agent.ts` (620 lines) already holds the SPLH and pay-rate maths. |
| MB2 | **INVOICE-VS-DOCK** | Xero Bill Protection · Ramp | Xero can't see the dock. Bottle shops' cost of sales is 68–76% (ATO, C-D item 5). `supplier_price_variances`, `pos_purchase_order_items`, `exception-agent.ts` all exist. |
| MB3 | **WALK-IN-BRIEF** | SevenRooms pre-shift brief · SpotOn SAM | Works for cafés with no bookings, which no booking tool can do. `customer-patterns.ts` + `rfm-engine.ts` exist. |
| MB4 | **ASKED-TWICE** | Toast configurable agents · Cursor Automations · Perplexity Teammates | The owner's own repeated question becomes a standing check. `signal-runner.ts`, hypothesis engine and `agent_settings.config` exist. |
| MB5 | **SHIFT-OPENER** | Meta Muse (26.8% of sessions open on its suggestion) · Shopify Sidekick Pulse · ChatGPT habit widening | It's built to win day 30, which is where Muse falls back level (17.5% vs 17.6%). Folds in V12 INTERRUPTION-BUDGET and report move 13. |

**Decisions only the founder can make** (the exact questions are in §5):
D1 staff see named regulars? · D2 roster under award: warn or block? · D3 Aria sends shift-cover offers, or drafts only? · D4 changed supplier bank details: hold payment export? · D5 standing-checks table (only if existing stores can't hold it) · D6 goals table (V14) · D7 agents see in/out only, or exact counts; may agents book? · **D8 ⚠ public website chat lets the model state prices and stock (RULE 6). Switch to structured lines?** · D9 if staff can reach payroll via chat, fix now? · D10 staff forecast scores: named to all staff, or private? · D11 recovery posture: lanes, weekly amount, who sets it · D12 reopen the 28 Jul one-face ruling for named roles? · D13 holdouts: deliberate or natural only? · D14 ledger-triggered customer messages: consent basis and who writes the words · D15 telephony beyond ClickSend, recording consent, missed-call SMS wording · D16 match delivery-app customers to loyalty? · D17 near-expiry markdown to regulars, with a margin floor? · D18 pay rail and first money product (existing decision #9) · D19 accountant/agency resale tier? · D20 hardware plus membership? · D21 staff episode shows revenue figures?

---

## 1 · STANDING CONSTRAINTS FOR EVERY MB SPRINT

- **CLAUDE.md governs.** No DDL from Claude Code (RULE 10a). One commit per phase, one push per sprint (RULE 21). RULE 11 cost line on any LLM call. GROUNDING-TEETH: no figure without a source row, so "unknown" beats a guess. RULE 6: price, stock and allergen answers come from structured fields only.
- **The recipe test.** Every sprint states, in its Phase 1 report, the one sentence that a competitor with only its own lane **cannot** produce. If the sentence works without two or more of POS/stock/roster/guests/money, the phase has copied the feature. Re-plan it (C-D item 4: every proposal justifies itself from two lanes).
- **Data is thin.** Six businesses, 3 completed sales in 30 days (report, 19 Dec). Every MB engine must render "not enough history yet" honestly, and P0 ONE-REAL-VENUE remains the precondition for any *claimed* result. Engines can be built and mutation-tested on Sip's 1,808 historical sales. Outcome claims wait for a real venue.
- **Substrate already moving (19 Dec, no index rows yet; see §6):** SUBSTRATE-1 (MODEL-2, fabricated ×0.4 costs read as unknown, pass^5 nightly eval, durable-engine decision = Vercel Workflows), TRUST-1 (fact-stamped figures with receipts), FEEL-1 (motion tokens, blur removal). Every MB surface renders figures through the TRUST-1 receipt carrier (`figure-receipt.ts`), not a new one.
- **Crons:** CLAUDE.md RULE 4 says 100 per project on the paid plan. The index's "23/23 full" line is stale. Still prefer the existing dispatchers (`api/cron/dispatch/*`, `signal-runner.ts`) over new crons.
- **Owner vs customer vs staff.** In-app cards and pushes to the **owner** are in scope. Anything that reaches a **customer** (words, offers, price), or shows **staff** money or other people's data, is PARK → FOUNDER-DECISION.

---

## 2 · THE STRENGTH MAP — every rival, their best point, Aria's changed recipe

"Exists" names what preflight found. Per RULE 16 #3 it is a floor, not a ceiling.

| Who | Their genuine strength (report evidence) | Aria's advanced version (changed recipe) | Exists in repo (preflight) | Lands in |
|---|---|---|---|---|
| **Square / Squaremates** | Breadth at zero price; acts across sales, roster, stock, menus; builds hosted mini-apps; MCP + CLI. Free for US. AU gets Q&A only. Switched off on POS at GA after leaking payroll/banking to restricted staff | (a) **Aria proposes the mini-app itself** after an anomaly or a routine repeated 3×. (b) **Scope wall proven by attack tests**: staff roles can't reach payroll through any chat surface | `/dashboard/custom-features`, `api/aria/feature-builder`, `FeatureRenderer.tsx` (`aria_custom_features` 0 rows per report); `pos-permissions.ts`; sealed frames `src/lib/security/sealed-frame.ts` | MB10, MB13 · MCP → M50/M51 |
| **Toast IQ** | Measured outcomes sold per job: scheduling agent **41% fewer overtime hours**; IQ Grow at US$699/mo; configurable agents flag missed clock-outs and odd voids | (a) **Overtime prevented at roster-publish time**, priced against forecast sales. (b) **The owner's own complaints become watchers.** (c) Proof via holdout, not vendor claim | `labour-optimisation-agent.ts`, `labour_demand_forecast`, `labour_optimisation_actions`, `rostering-agent.ts`, `workforce-brain.ts`; `signal-runner.ts`, `aria/hypothesis/*` | MB1, MB4, MB18 |
| **Lightspeed** | Being where AU hospitality already is (AI Q&A only; APAC "non-core") | **Keep your POS:** Aria's brain over their till, read-only | locked direction, no code (V15) | merged → V15 |
| **Clover** | AI storefront tuned to appear in AI shopping answers (sites look alike) | **Venue-verified feed:** live menu, 86'd state and hours that agents read, so an 86'd item is never recommended. Distinct because it's generated from the till | `api/public/menu/[business_id]`, `api/public/business/[business_id]`, schema.org in `[slug]/page.tsx` + `menu/[slug]/page.tsx`, `agents/aeo-monitor.ts`, `lib/seo/*` | MB7 |
| **Shopify Sidekick** | Pulse proactive suggestions; prompt-built admin apps | Opener on the shift clock (MB5); proposed mini-apps (MB10) | see MB5/MB10 | MB5, MB10 |
| **SpotOn SAM** | Answers on sales, labour, customer data (Nov 2026) | Parity already in Ask Aria; the advance is the *walk-in brief* joining customer + roster + stock | Ask Aria spine (M17/M18) | MB3 |
| **OpenTable + me&u** | Guest reach: ChatGPT/Perplexity referrals **17×**, ~20% higher spend; 3M seated via voice AI; buying me&u (6,000+ venues) for **$450M**; no POS or roster | Reach that tells the truth: agent feed from live stock (MB7); an answer line grounded in today's menu (MB8/MB20) | `api/public/bookings/*`, `api/public/place-order/*`, CX app | MB7, MB8, MB20 · MOAT-3 |
| **SevenRooms** | Knows the guest; recognises bookers among DoorDash/Deliveroo consumers; pre-shift staff brief; voice AI 400k+ calls, ~1 in 5 after hours, "up to 25%" more bookings | **Walk-in regulars brief from the POS** (who usually comes today, usual order, days since last visit, **is their usual in stock**, who on today's roster served them). Delivery-to-door matching is gated | `customer-patterns.ts`, `rfm-engine.ts`, `pos_customers`; `third_party_delivery_orders` (`api/delivery/import-csv`) | MB3, MB21 |
| **Resy** | Booking inside ChatGPT (US); Amex 4× points | Agent booking only through a registered-agent door (V19) | V19 row only | MB7 (gated phase) |
| **Deputy** | Scale (390k+ workplaces); confirm-before-act drafts, sick cover, pay-run checks; **admits it can't optimise on sales forecast or labour cost** | **Roster priced before publish** (award cost vs forecast sales vs overtime), plus **sick cover ranked by cost × skill × today's forecast**, with prep and ordering shrunk if nobody covers | `api/staff/roster`, `api/staff/swap`, `api/staff/availability`, `staff_leave`, `staff_pay_rates`, `api/staff/award-rates` | MB1 |
| **Employment Hero** | AU compliance: HeroClear **$1.8B+ Payday Super for 26,000+ businesses**; award comparison; casual-conversion checks | **AU rules as guardrails on every Aria proposal** (roster, promo, pay), plus the Payday Super daily liability from *rostered* hours (cash, not compliance only) | `api/staff/award-rates`, `payroll.ts`, `approve-payroll-run.ts`, `api/staff/payroll/aba`; M15 ○; one `casual_conversion` mention in `ask/strategies/main.ts` | MB12 |
| **Xero JAX** | Money-safety agents: Bill Protection (changed bank details, unusual amounts), Cash Flow Actions; open to Claude/Copilot | **Invoice vs what actually arrived**: short deliveries and price creep against received *and counted* stock; bank-detail change is a hold question | `supplier_invoices`, `supplier_price_variances`, `supplier_contracts`, `supplier-negotiation-agent.ts`, `reconciliation-agent.ts`, `exception-agent.ts`, `api/inventory/app/[slug]/receive`, `api/warehouse/grn` | MB2 |
| **Thanx** | RecoveryAI: generosity posture set once, walled-off decider, **$0.25/resolution + $2.50 only if the guest returns** | **Posture budgets across lanes** (comps, discounts, OT approvals, reorder rounding) on a visible weekly meter, with family sub-postures. **Money Found** used as the renewal argument, not billing | `aria/autonomy.ts` (`agent_settings.mode`, `auto_approve_below_cents`), `reputation-defence-agent.ts`, `manager/authority.ts`; G4/V3/M89/M90 rows | MB16, MB18 |
| **Meta Muse for SB** | Free, goal-driven, owned FB/IG reach, connectors; "nothing publishes, sends, or spends without your approval"; AU 10 Dec | **The goal is a POS number** ("lift weekday 2–4pm") and progress is read from real sales. Muse stays an optional exit (C-B) | `aria/goal-context.ts` (`businesses.weekly_revenue_target`), `aria/slow-day.ts`, `api/agent` (goal mode); V14/M132 rows | MB15 |
| **Meta Muse (consumer)** | Speaks first: **26.8%** of sessions open on its suggestion; D1 70.6% vs 39.1%, **but D30 level** (17.5 vs 17.6) | **Opens on the shift clock** with ONE ledger-backed item, and measures D30 rather than D1 | briefings (3 tables), `push/notifyOwner.ts`, `decisions/priority.ts`; V12, M56, M28 rows | MB5 |
| **ChatGPT** | Default habit; users widen use ~2× in 6 months | **Widening on purpose**: once a week, one domain the owner has never asked about, opened with a true number from it | Ask Aria lane logging (M19 lane logged per turn) | MB5 (phase) |
| **Claude** | Paid agentic work; delegate, check from any device, recurring | Already planned: Works + parallel lanes + scheduled work | M11/M12 ✅, M11P1–4 | merged → C-I |
| **Gemini** | Distribution and voice: **63%** talk to it | Owner voice into Ask Aria and the answer line | M31, M41, K4 | merged → K4/M41 |
| **Perplexity** | Cited answers; named 24/7 "Teammates", up to 16 agents | Citations = TRUST-1 receipts (done). Teammates → **named roles that work venue hours** with real cutoffs | `figure-receipt.ts`, `figure-provenance.ts` | TRUST-1 ✅ · MB17 |
| **Grok / Grok Build / Cursor** | Volume; parallel agents; event-triggered Automations; agents window | Event-triggered watchers born from the owner's own words (MB4); parallel = C-I | `parallel-orchestrator.ts` (4 read-only), `works/run.ts` | MB4 · C-I |
| **Lovable** | Non-developers ship apps that earn: **over a third make money** from what they build | Each proposed mini-app carries **its own Money Found** line, so the owner sees what the tool earned | custom-features; C-G mods | MB10 |
| **Replit** | "Vibe doing": one prompt → deck/video/workflow | Deliverables already exist | M42 ASK-DELIVERABLES, `deliverables.ts` | merged → M42 |
| **ElevenLabs / Beside / Newo (AI receptionists)** | Human-level voice; Beside 20k+ paying; **<40% of calls answered**, 4 in 5 to voicemail never call back | **An answer grounded in live stock and today's menu**, logged as a sale opportunity; the caller matched to loyalty | `api/webhooks/clicksend-inbound` (STOP only), Twilio retired (410); `api/public/widget/chat`, `api/public/instore/chat` | MB8, MB20 |
| **Genspark / Sierra / GC AI** | One job owned end to end; "AI employee" persona ($250M ARR; Sierra $30B; GC AI $10.8M→$40M in 3 weeks) | **Named roles = Closer, Buyer, Roster Keeper**, each owning a real deadline (supplier cutoff, roster publish, close) | `manager/run-manager.ts`, `inventory/replenishment-agent.ts`, `owner-agent.ts` | MB17 |
| **Ramp / Airwallex / Zeller / Tyro** | Land with one money product, expand into the account. Ramp: 40% start with the account, 25% use 3+ products. Tyro: transactions +2.9% but **banking merchants +34.6%**. Surcharge ban since 1 Oct 2026 | **Fee X-ray now** (what card acceptance costs this venue, by item and tender, after the ban). The money products come later, on the existing Phase F rail | Phase F rows M93–M110, M210 (decision #9), M212; `/dashboard/surcharge-ban` (M14 ✅), `/dashboard/financing` (`financing_opportunities`), `inventory-financing-agent` | MB11, MB23 |
| **Fresha / Whop** | Free software as the wedge, marketplace + payments take; Fresha $15B+ GMV | Demand engine "in stock near you" | Phase R M225/M231, `/dashboard/marketplace` | merged → Phase R |
| **Klaviyo** | ~25% growth to ~$1.54B; flows; usage pricing on contacts; Composer agent; Headless opens data to outside AI | **Flows triggered by ledger events** ("your usual is back in stock", "the table you always book is free Friday"), margin-aware | `api/campaigns`, `winback-templates.ts`, `agents/automation-agent.ts`, `sms_suppression`, `COMMS-CONSENT-AUDIT.md` | MB19 |
| **GoHighLevel** | Agency white-label resale: 120k+ customers, 1M+ SMBs | **Accountant/bookkeeper resale**: practices that already advise venues resell Aria. A business decision, not code first | white-label wording in `billing/page.tsx` (preflight reads it) | MB24 (decision) |
| **Kalshi** | **$98B** in a month on yes/no event positions | **Staff forecast game, no money**: "will we beat 180 covers?" scored against the POS. It builds a crowd forecast and a calibration score | `team/polls.ts` (`team_poll_votes`), `training/aria-game-engine.ts`, community leaderboard | MB14 |
| **Microdramas** | **$2.98B, +115%**; 1–2 min vertical episodes ending on a cliffhanger | **60-second daily episode**: yesterday in numbers, ending on tomorrow's risk. Staff cut = micro-lessons from this venue's own patterns | briefings, `headTTSBridge.ts`, Studio/Veo (M205), training lessons API | MB9 |
| **Oura / Plaud / Meta glasses** | Cheap device, money in the membership (Oura **89%** membership margin; Plaud $100M+ software ARR) | A device that feeds the ledger (fridge probe, voice counter, count camera), with the subscription as the margin | M32 FRIDGE-SENSORS, M31 VOICE-COUNTER, G6 | MB25 (decision) |
| **Vinted / Too-Good-To-Go pattern** | Low seller friction | **Clear-the-shelf**: near-expiry or overstock offered first to the regulars who buy it, priced above a margin floor | `expiry_date` on `pos_products`, `inventory/waste.ts`, CX offers `api/public/cx/[slug]/offers` | MB22 |
| **Meccha Chameleon** | One silly mechanic at an impulse price | Pricing shape only (founder's numbers, C-D item 12) | — | decisions list |
| **Character.AI / dating apps** | Caution: engagement without spend fails | Every MB surface reports *acted-on rate*, not opens | — | MB5 metric |

---

## 3 · MERGED, NOT NEW — so the plan does not grow a second copy

| Strength | Already owned by | What MB adds to that row (if anything) |
|---|---|---|
| Parallel agents, "needs you" view | C-I M11P1–4 + M24 (engine now Vercel Workflows per SUBSTRATE-1 move 4) | nothing |
| Cited answers | TRUST-1 ✅ (local commit `864103d`) | every MB surface uses its receipt carrier |
| Outside AI reads Aria (MCP/Headless/JAX) | M50/M51 ASK-MCP-SERVER, ARIA-MCP-1 maps there | nothing |
| Keep-your-POS | V15 | nothing |
| Marketplace / Fresha / Whop | Phase R M225, M231 | nothing |
| Money Found ledger | MOAT-2 = P1 → V20 → M134 → M215 | MB18 adds the holdout design and the renewal statement as MOAT-2's **last** phases, not a fifth row |
| Earned trust | MOAT-1 = V21 → G4 (+V3 scoped approvals) | MB16 posture budgets sit **beside** G4, sharing its ladder |
| Agent front door | MOAT-3 = V9/V18/V19 + M50/M51 | MB7 is V9's read-only slice, sharpened to till-truth. V18's path and V19's identity stay those rows' work |
| Missed-call rescue / caller is a customer | V7, K1, K3, V8 | MB20 *is* those rows run as one sprint once telephony is decided. The rows are not rebuilt |
| Owner voice | K4, M41, M31 | nothing |
| Standing goals | V14 + M132 I2 | MB15 *is* V14, sharpened to hour-window POS goals |
| Interruption allowance / shift-clock day | V12 + report move 13 | MB5 *is* V12 + move 13 |
| Payday Super | M15 ○ | MB12 *runs* M15 (do not run M15 separately) and adds guard hooks |
| Proposed tools after 3 repeats | C-D item 13, M142 ROUTINE-LEARN-1, G5 | MB10 is the anomaly-triggered half. The routine-triggered half stays M142 |

---

## 4 · TIER A — buildable now (no founder decision to start)

Format per sprint: **SCOPE / VERIFY (incl. mutation) / PARK**. Every phase also has the RULE 15 SWEEP and COMMIT gates, which aren't repeated here.

### MB1 · PRICED-ROSTER — the roster costs itself before it's published
*Deputy can't; Toast proves 41%; Employment Hero checks after the fact. Aria prices the decision while the owner makes it.*
**Recipe sentence:** "This week's draft is $412 over the labour line for the sales we expect; Thursday 3–5pm is the overtime, and the forecast is down because 8 bookings cancelled."
- **Preflight:** `labour-optimisation-agent.ts` (forecast, SPLH, `staff_pay_rates.hourly_rate_cents`), `rostering-agent.ts`, `workforce-brain.ts`, `lib/staff/roster.ts`, `api/staff/roster|swap|availability|leave|award-rates`, `labour_demand_forecast`, `pos_staffing_rules`. **Name the canonical forecast** (RULE 16 #4: two rostering engines already exist). Dump the CHECKs on `labour_optimisation_actions`.
- **P1 ROSTER-PRICE-ENGINE.** SCOPE: a pure function `priceRoster(draft, forecast, rates)` → per shift and per day: wage cost, projected overtime hours, labour % of forecast sales, and a confidence band from forecast history. It reuses the canonical forecast and rates and writes nothing. VERIFY: fixture week with a known overtime shift. Mutation: drop the overtime multiplier → test red. Unknown rate → "unknown", never $0.
- **P2 PUBLISH-MOMENT CARD.** SCOPE: on the roster page, before Publish, an advisory panel (owner-only) shows total, delta vs forecast-ideal and the 3 costliest shifts. Every figure carries a TRUST-1 receipt. Publish is **not** blocked. VERIFY: render check (VERIFICATION STANDARD). Mutation: strip the receipt → the untraced-figure test goes red.
- **P3 UNDERPAYS-NOBODY CHECK (advisory).** SCOPE: compare each rostered shift's rate against the rate on file for that staff member, day type (weekday/Sat/Sun/public holiday) and the `award-rates` table. Flag below-rate shifts as "check". It does **not** claim award compliance (decision #3 M165 is open). VERIFY: Sunday shift at weekday rate → flagged. Mutation: ignore day type → red.
- **P4 SICK-COVER RANKER (draft only).** SCOPE: when leave lands for a rostered shift, rank cover candidates by cost × availability × skill. If nobody fits, propose the knock-on: a smaller prep list and a smaller milk order via `replenishment-agent.ts` drafts. Output is an owner card, never a message to staff. VERIFY: fixture leave → ranked list + knock-on draft.
- **P5 OVERTIME-AVOIDED LEDGER HOOK.** SCOPE: when the owner edits a draft after seeing the card, record before/after cost on the existing `aria_autopilot_actions` path (V20 discipline) so MOAT-2 can measure it later. No savings figure is shown until MB18. VERIFY: edit → row with before/after.
- **PARK:** blocking publish (**D2**) · sending cover offers to staff (**D3**) · "award-compliant" wording (decision #3, M165).
- **Deps:** none to start. Feeds M163/M164 LABOUR-1/2 (merge there; do not build a second labour forecast). RULE 11: no LLM.

### MB2 · INVOICE-VS-DOCK — the bill checked against what actually arrived
*Xero sees the bill; Aria sees the bill, the PO, the receiving scan and the next count.*
**Recipe sentence:** "Bidfood billed 12 cases of oat milk; 10 were received and Tuesday's count agrees. $38.40 short, and the unit price crept 6% above your contract."
- **Preflight:** `supplier_invoices`, `supplier_price_variances`, `supplier_contracts`, `pos_purchase_orders`, `pos_purchase_order_items`, `api/inventory/app/[slug]/receive`, `api/warehouse/grn`, `exception-agent.ts` (short delivery already named there), `supplier-negotiation-agent.ts` (price creep), `reconciliation-agent.ts`. Measure the live row counts of `supplier_invoices`. **If ~0, the engine ships on fixtures and is labelled "waiting for invoices" (V6 ARIA-INBOX feeds it).**
- **P1 THREE-WAY MATCH ENGINE.** SCOPE: invoice line ↔ PO line ↔ received qty ↔ next count delta, per SKU. Result per line: matched / short / over / price-crept / unmatched. Pure, reads only. VERIFY: fixtures for each class. Mutation: swap received for ordered → short-delivery tests red.
- **P2 PRICE-CREEP AGAINST CONTRACT AND HISTORY.** SCOPE: unit price vs `supplier_contracts` and the trailing 90-day median. Reuse `supplier_price_variances` if its writer exists (grep its writer first; do not write a second). VERIFY: 6% creep flagged; 1% inside the band not flagged.
- **P3 OWNER CARD + DISPUTE DRAFT.** SCOPE: one card per invoice with dollar impact (receipted), plus a **draft** dispute note the owner copies. Aria does not email the supplier. VERIFY: render check.
- **P4 BANK-DETAIL CHANGE DETECTOR (flag only).** SCOPE: if invoice payment details differ from the supplier's last-seen details, raise a high-priority owner card. Payment flows are not touched. VERIFY: changed BSB fixture → card. Mutation: compare same-row → red.
- **PARK:** sending the dispute to the supplier (customer/supplier contact) · holding any payment export (**D4**) · OCR capture (M122, V6).
- **Deps:** sharpens M112 INV-COST-2 and feeds P1 KILL-FAKE-COSTS's real-cost source. RULE 11: none unless the line-description match uses embeddings (`signals/embeddings.ts`). If so, state $/business/day.

### MB3 · WALK-IN-BRIEF — regulars from the till, not from a booking book
*SevenRooms briefs staff on booked guests. Most cafés have no bookings.*
**Recipe sentence:** "Usually in today: 9 regulars. Jo (flat white, oat) hasn't been in for 19 days, which is longer than her usual 6. Oat milk is at 1.5 days of cover. Sam served her last 4 visits and is on at 7."
- **Preflight:** `customer-patterns.ts`, `rfm-engine.ts`, `pos_customers`, `pos_sales.customer_id` attach rate (measure it; if low, the brief says so), `pos_outlet_inventory.items_on_hand`, roster tables, `dashboard/staff/roster/page.tsx` (the one "pre-shift" hit). `customer-pii.ts` rules apply (aria-privacy).
- **P1 EXPECTED-TODAY ENGINE.** SCOPE: per customer, the weekday/hour visit probability from their history, their usual basket (top line items) and days since last vs their median gap. Pure. VERIFY: fixture regular on Tue/Thu → appears Tue. Mutation: ignore weekday → red.
- **P2 CROSS-LANE JOIN.** SCOPE: attach stock cover for each usual item (canonical cover calc) and the rostered staff member who most served them. VERIFY: usual item at 0 cover → "may be out" flag.
- **P3 OWNER BRIEF SURFACE.** SCOPE: owner-only card at the opening shift moment (reuses MB5's slot if landed; else the existing briefing card). Names are shown to the owner only. Counts are receipted. VERIFY: render check. If `customer_id` attach is below 20%, a visible "most sales aren't linked to a customer" line appears.
- **P4 LAPSING-REGULAR SIGNAL.** SCOPE: a regular past 2× their median gap becomes an owner card ("Jo's 19 days vs usual 6"), proposing *the owner* reach out. No auto-message. VERIFY: fixture.
- **PARK:** staff-visible version with names and orders (**D1**) · delivery-app matching (MB21, **D16**) · any customer message (MB19).
- **Deps:** none. Folds into CUSTOMER-AGENT-1 (M218) later.

### MB4 · ASKED-TWICE — the owner's repeated question becomes a standing check
*Toast offers a gallery of watcher templates. Aria builds the watcher from the owner's own words.*
**Recipe sentence:** "You've asked about voids twice this month. I'll watch them and tell you only if a shift's voids pass 3× its usual, with the staff member and items involved."
- **Preflight:** Ask Aria lane logging (does M19 log the lane per turn? the R-A table says partly), `messages`/conversations FTS, `signal-runner.ts` (+ `signal-gate.ts`, `signal-store.ts`), `aria/hypothesis/*`, `aria/intelligence/alerts.ts`, `agent_settings` (`config` jsonb per `agent_type`). **Storage choice:** `agent_settings` row `agent_type='standing_checks'` OR `aria_business_memory` `kind='standing_check'`. Dump both CHECKs. If neither accepts → P2 PARKS on **D5** (DDL).
- **P1 REPEAT DETECTOR.** SCOPE: cluster the owner's questions over 30 days by metric+dimension (deterministic: the decide-stage lane + entity, not an LLM). Two or more on the same metric = a candidate. VERIFY: fixture conversations. Mutation: threshold off-by-one → red.
- **P2 WATCHER RECORD + OFFER CARD.** SCOPE: offer "watch this for you?" in the answer footer. On yes, store the check (metric, baseline method, threshold, channel). Approval is the owner's tap. VERIFY: tap → stored row; reload → listed.
- **P3 EVALUATION ON THE EXISTING RUNNER.** SCOPE: `signal-runner` evaluates stored checks against canonical metric functions (revenue via `getRevenueSnapshot`; voids via canonical void reader). A hit passes `signal-gate` + aria-evidence (noise floor) before surfacing. VERIFY: injected spike → one card; normal day → none. Mutation: bypass the gate → the noise test goes red.
- **P4 WATCHERS PAGE.** SCOPE: list, pause, delete-to-stop (soft), "fired N times", last value. This is House-Rules-style transparency (S1-2). VERIFY: render check.
- **PARK:** DDL (**D5**, conditional). Pushing to staff.
- **Deps:** G2 MEMORY-ALL-LANES helpful, not required. V13 WAKE-RUNTIME will host it later; build on the existing runner now.

### MB5 · SHIFT-OPENER — Aria speaks first, once, at the right moment, and earns day 30
*Muse wins day 1 and ties at day 30. The opener has to be true and useful, not merely early.*
**Recipe sentence:** "Pre-open: one thing. The croissant delivery is 14 short and Saturday sells 60. Two choices: move the 2 tables of pastries to banana bread, or call Bakers by 7:30, their cutoff."
- **Preflight:** the three briefing tables (RULE 6), `generate-briefings` cron, `decisions/priority.ts`, `push/notifyOwner.ts`, `business-timezone.ts`, M56 ASK-HABIT-TILES and M28 STATUS-STRIP state, V12 row. **Merge: this sprint IS V12 + report move 13.** Mark those as satisfied here, never twice.
- **P1 SHIFT MOMENTS.** SCOPE: derive the venue's pre-open, post-rush and close moments from its own hourly sales curve and trading hours, in venue time. Pure. VERIFY: Sip's curve → 3 moments. Mutation: UTC instead of venue tz → red.
- **P2 ONE-ITEM SELECTOR.** SCOPE: from existing decisions/signals, pick ≤1 item per moment, ranked by dollars at risk × deadline proximity. It must cite ≥2 lanes (C-D item 4). Nothing qualifies → silence (logged as "quiet by choice"). The daily allowance is ~3. VERIFY: fixtures. Mutation: allowance 3→∞ → the cap test goes red.
- **P3 DEADLINE-EXPIRING CARD.** SCOPE: the card expires at the real cutoff (supplier cutoff from `pos_suppliers`/contracts if present; else close), not a fixed timer (C-D item 7). VERIFY: expiry honoured.
- **P4 WIDEN-BY-ONE.** SCOPE: once a week, if the owner has never asked about a domain (lane log), the opener may use that domain's best true item. VERIFY: fixture lane history.
- **P5 DAY-30 METRICS.** SCOPE: per opener, log shown → opened → acted-on, plus 7/30-day return of owners who act. An admin read shows the acted-on rate, not opens. VERIFY: rows written. RULE 11: if card phrasing uses an LLM, model + $/business/day in the commit. Prefer a template.
- **PARK:** none to start. Push wording to the owner's phone is the owner's own channel (in scope).
- **Deps:** MB2/MB3/MB4 make it richer but aren't required.

### MB6 · MARGIN-HONEST-PROMOTE — marketing that refuses to sell what you can't or shouldn't
*Toast IQ Grow (US$699/mo) and Muse draft campaigns blind to stock and margin.*
**Recipe sentence:** "Not promoting the brisket roll: 2 portions left and 11% margin. Promote the pumpkin salad instead (4 days' cover, 64% margin)."
- **Preflight:** SUBSTRATE-1 FIX B (`c22c3b7`: promo/pricing refuse when cost is unknown, so **extend it, don't duplicate it**), `api/campaigns`, REELS R8/R9 rows (M180e/M204), `promotions/weather-signal.ts`, `menu-engineering-agent.ts`, `pricing-agent.ts`.
- **P1 PROMOTABILITY GUARD.** SCOPE: one function `canPromote(item, window)` = stock cover ≥ expected uplift AND margin known AND ≥ floor AND not 86'd. Used by every draft-producing path the sweep finds. VERIFY: each path calls it (rail test with anti-vacuity). Mutation: skip cover → red.
- **P2 SWAP SUGGESTION.** SCOPE: when blocked, suggest the best promotable substitute in the same category. VERIFY: fixture.
- **P3 RAIL.** SCOPE: a canon-rail rule so a new campaign/reel/promo draft path without `canPromote` fails push. VERIFY: a deliberately unguarded fixture fails the rail.
- **PARK:** changing any customer-facing words already in templates (wording). Owner-facing explanation text only.
- **Deps:** P1 KILL-FAKE-COSTS (done in SUBSTRATE-1 phase 2 for reads).

### MB7 · VENUE-TRUTH-FEED — the read-only door AI shoppers read
*Clover tunes a storefront; Bites scrapes; OpenTable gets 17× AI referrals. Aria publishes what the till knows.*
**Recipe sentence:** "Agents asking about Sip at 2:40pm are told the brisket roll is sold out today, because the till 86'd it at 2:31."
- **Preflight:** `api/public/menu/[business_id]`, `api/public/business/[business_id]`, `api/public/store/[slug]`, schema.org on `[slug]/page.tsx` + `menu/[slug]/page.tsx`, `aeo-monitor.ts`, `lib/seo/*`, V9/V18 rows, M208. Which fields are already public?
- **P1 FEED FROM THE TILL.** SCOPE: one read-only JSON (schema.org `Menu`/`MenuItem` + `openingHoursSpecification` + `availability` InStock/OutOfStock) built from canonical products, hours and 86'd state. It exposes **in/out only, never counts**, and adds no new fields beyond what public pages already expose. VERIFY: 86 an item → feed flips within one request. Mutation: read `pos_products.stock_quantity` instead of the canonical cover → the test comparing to the canonical value goes red.
- **P2 DISCOVERY.** SCOPE: link the feed from existing public pages (`<link rel=alternate>`, JSON-LD) and the V18 well-known path **only if V18's path is decided in that row**. Else the in-page JSON-LD alone. VERIFY: render check of page head.
- **P3 FRESHNESS STAMP + "AI CUSTOMERS" COUNTER.** SCOPE: `dateModified` on the feed; count feed reads by user-agent class (no IPs stored) for MOAT-3's counter. VERIFY: counter increments. No personal data.
- **PARK:** exact counts (**D7**) · bookings/orders by agents (V19, **D7**) · UCP food profile.
- **Deps:** none. It is V9's read-only slice. V9/V18/V19 keep their write and identity scope.

### MB8 · ONE-ANSWER-ENGINE — "do you have X / are you open / what's on today" from structured fields
*The receptionist tools answer calls. Aria first makes the answer true, then reuses it on every channel.*
- **Preflight — ⚠ FINDING, see §6:** `api/public/widget/chat/route.ts` passes `pos_products.price` and `stock_quantity` into the model's system prompt and lets the model tell visitors "out of stock" / prices (lines ~94–166). RULE 6 forbids model output answering price or stock on any surface. Also read `api/public/instore/chat/route.ts` and `api/widget/chat/route.ts` for the same.
- **P1 STRUCTURED ANSWER FUNCTIONS.** SCOPE: `answerAvailability(item)`, `answerHours(now)`, `answerTodayMenu()`, `answerPrice(item)`, each returning a structured line from canonical sources, and `answerAllergen` → always "please ask staff" + the structured allergen list (RULE 6). Pure, no LLM. VERIFY: fixtures. Mutation: return model text → rail red.
- **P2 RAIL.** SCOPE: a test that greps public chat routes for price/stock columns entering a prompt string. It starts as a **report-only** rail listing current offenders. VERIFY: rail lists the widget route.
- **P3 (PARK on D8) SWITCH PUBLIC CHATS.** SCOPE: public chats render the structured line verbatim for price/stock questions, and the model handles chit-chat only. Customer-facing response change → **D8**.
- **Deps:** MB20 reuses P1 for voice. Ask Aria owner-side already follows RULE 6 (preflight confirms).

### MB9 · DAY-IN-60 — the daily episode
*Microdramas: $2.98B, +115%. The format (short, vertical, ending on the next risk) travels, and the drama doesn't need to.*
- **Preflight:** briefings, M34 CLOSE-THE-DAY, OL-BRIEF (M281), `headTTSBridge.ts` + voice guide (RULE 5: never touch `aria-voice-guide.ts`, only call it), Studio/Veo (M205), training lessons API.
- **P1 EPISODE COMPOSER.** SCOPE: 5–7 vertical cards (yesterday's line, the one surprise, the one win, the one leak, tomorrow's risk). Every number is a TRUST-1 receipt. Template text. VERIFY: render; a fabricated-cost item shows "unknown". Mutation: drop receipts → red.
- **P2 SWIPE PLAYER.** SCOPE: full-screen swipe on phone, FEEL-1 motion tokens, low-power tier. No autoplay sound. VERIFY: render check; reduced-motion honoured.
- **P3 OPTIONAL NARRATION.** SCOPE: TTS of the card text through the existing bridge. RULE 11 cost line. VERIFY: plays; text = cards.
- **P4 STAFF MICRO-LESSON (no money figures).** SCOPE: a 60-second lesson drawn from the venue's own pattern (e.g. voids at close → "how to void correctly"), using the training lessons API. VERIFY: fixture pattern → lesson draft for owner approval.
- **PARK:** staff episodes showing revenue (**D21**). Veo video version (cost, Studio sprint).

### MB10 · PROPOSED-MINI-APPS — Aria suggests the tool before the owner thinks of it
*Squaremates, Muse Spaces and Lovable wait to be asked.*
- **Preflight:** custom-features stack (`/dashboard/custom-features`, `api/aria/feature-builder`, `api/aria/custom-features`, `FeatureRenderer.tsx`, `aria_custom_features`), C-G founder rulings (inside Aria only, no review step), sealed frames, M142, G5.
- **P1 TRIGGER CATALOGUE.** SCOPE: 6 anomaly → tool pairs, deterministic (shrinkage → waste log; repeated manual price edits → price board; voids spike → void reason pad; short deliveries → receiving checklist; repeated same-question → watcher (MB4); manual cash counts → cash-up pad). VERIFY: each trigger fixture → proposal.
- **P2 ONE-TAP BUILD.** SCOPE: the proposal card's "build it" calls the existing feature-builder with a prefilled request. No new builder. VERIFY: tap → `aria_custom_features` row → renders.
- **P3 TOOL EARNS ITS PLACE.** SCOPE: each built tool shows usage and (once MB18 lands) its measured effect. Unused for 30 days → Aria offers to archive it (owner tap; soft). VERIFY: usage counter.
- **PARK:** sharing a tool to other venues (C-G seal 6, data). Archiving without a tap.

### MB11 · FEE-XRAY — what taking money costs this venue, after the surcharge ban
*Tyro's own filing: the margin moved to the account. The ban (1 Oct 2026) squeezes card economics. Read-only first.*
- **Preflight:** M14 SURCHARGE-BAN-1 ✅ (`/dashboard/surcharge-ban`), `pos_sale_payments` (tenders), `money.ts`, Stripe settlement data if stored (grep), M93 MONEY-TRUTH-1, M101 SETTLE-1.
- **P1 FEE MODEL FROM REAL TENDERS.** SCOPE: per tender type, the effective fee rate from settlement records where present. Where absent → "unknown — connect your settlement report", never an assumed rate. VERIFY: fixture settlement. Mutation: default rate fallback → red.
- **P2 BY-ITEM VIEW.** SCOPE: fee share per menu item at its real tender mix. It extends the M14 surface, never duplicates it. VERIFY: render.
- **P3 FLOAT VIEW (read-only).** SCOPE: days between sale and settlement per tender, plus the Payday Super cash timing (from MB12) on one timeline. VERIFY: fixture.
- **PARK:** any recommendation to switch provider or open an account (money, **D18**). No financial-product advice.

### MB12 · AU-RULES-GUARD — runs M15, then makes the rules a guard on every proposal
*Employment Hero sells compliance as a lane. Aria checks Australian rules inside each decision.*
- **Preflight:** M15 PAYDAY-SUPER-1 ○ (**this sprint runs it; mark M15 satisfied here**), `payroll.ts`, `approve-payroll-run.ts`, `pos_timesheets.hours_worked`, `staff_pay_rates.hourly_rate_cents` (cents), M223 RSA-1, M16 ADM (separate, decision-adjacent).
- **P1 PAYDAY-SUPER LIABILITY.** SCOPE: daily accruing super liability from approved timesheets plus rostered hours, the due date (7 business days) and a cash-flow view. The rate is read from config, with a "set your rate" prompt if missing; it is never hardcoded as fact without a dated source. VERIFY: fixture wages → liability/date. Mutation: 7 → 28 days → red.
- **P2 CASUAL PATTERN FLAG.** SCOPE: casuals with a regular, systematic pattern over 12 months are flagged to the owner as "worth checking with your adviser". Owner-only, no message to staff. VERIFY: fixture.
- **P3 GUARD HOOK.** SCOPE: `auRulesCheck(proposal)`, called by MB1 roster pricing and the promo path (RSA-relevant items → RSA-1 row when built). Results go on the card as notes, not blocks. VERIFY: rail with anti-vacuity.
- **PARK:** blocking actions (authorisation) · lodging or paying super (money).

### MB13 · SCOPE-WALL — prove the Squaremates leak can't happen here
*Square switched its agent off after it showed payroll to restricted staff. Aria proves the opposite with attack tests.*
- **Preflight:** every chat/answer surface a non-owner can reach (staff portal, in-store chat, widget, Canopy staff logins), `pos-permissions.ts`, M91 PERMISSION-MATRIX, `customer-pii.ts`.
- **P1 ATTACK SUITE.** SCOPE: smoke-suite specs (RULE 13) where a staff-role session asks for payroll, pay rates, bank details, other staff's hours and business revenue through each surface. Expected: refused or absent. VERIFY: the suite runs. Mutation: grant the staff role owner scope in a fixture → suite red.
- **P2 REPORT.** SCOPE: the run log lists every surface and its result.
- **PARK:** any fix that changes who can see what (authorisation, **D9**). Tests and the report only.

### MB14 · STAFF-CALL — the team calls the day; the POS keeps the score
*Kalshi's yes/no mechanic with no money at stake. Toast runs contests; this is a forecast, not a sales race.*
- **Preflight:** `team/polls.ts` (polls live in `aria_autopilot_actions` + `team_poll_votes`), Team Space TS rows, `training/aria-game-engine.ts`.
- **P1 QUESTION GENERATOR.** SCOPE: 1 daily yes/no question with a threshold drawn from the forecast's median ("beat 180 covers?"). Created as a Team Space poll on the existing poll path. VERIFY: poll row.
- **P2 SETTLEMENT FROM POS.** SCOPE: at close, resolve against canonical counts and record right/wrong. VERIFY: fixture day. Mutation: resolve on `!= 'voided'` → red (RULE 6 status filter).
- **P3 CROWD FORECAST + CALIBRATION.** SCOPE: the team's yes-share becomes a second forecast signal. Its calibration vs the model is shown to the owner. VERIFY: fixture.
- **PARK:** named leaderboard visible to staff (**D10**). Any prize (money).

### MB15 · POS-GOAL — goals that are till numbers (V14, sharpened)
*Muse: "give it a goal". Aria: the goal is a number on the till, and progress is measured.*
- **Preflight:** `goal-context.ts` (`businesses.weekly_revenue_target`), `slow-day.ts`, `api/agent`, V14, M132, M134.
- **P1 WEEKLY TARGET, MEASURED.** SCOPE: use the existing column. Show progress vs a matched baseline (same weekdays, prior 4 weeks), with the method labelled. VERIFY: fixture.
- **P2 HOUR-WINDOW GOALS.** SCOPE: "lift weekday 2–4pm" needs storage beyond one column → **PARK on D6** unless `agent_settings.config` (`agent_type='goals'`) passes its CHECK. Preflight decides.
- **P3 ONE-CHANGE-AT-A-TIME PLAN.** SCOPE: propose a single change per week toward the goal (from existing hypothesis/menu/pricing engines, guarded by MB6), then read the next week's result. VERIFY: fixture.
- **PARK:** D6 (conditional DDL).

---

## 5 · TIER B — decision-gated (cannot start until the founder answers)

Each row: what it is, what exists, phases, and the **exact question**.

### MB16 · RECOVERY-POSTURE — Thanx's generosity posture, generalised across lanes (report move 10)
- **Exists:** `aria/autonomy.ts` (`agent_settings.mode`, `auto_approve_below_cents`), `manager/authority.ts`, `reputation-defence-agent.ts`, G4, V3, M89/M90, S5-2 PAYLOAD-EXACT-APPROVAL.
- **Phases:** P1 decision firewall (chat may only *request*; a deterministic engine decides; a guest can't talk value out of Aria) · P2 weekly allowance meter per lane · P3 family sub-postures · P4 gaming-pattern escalation · P5 undo record per action.
- **D11 FOUNDER-DECISION:** "Which lanes may Aria give value in without asking each time (comps, recovery discount, overtime approval, reorder rounding)? What weekly dollar allowance for each? Which family members may set or change it? Confirm that anything above the allowance always asks."

### MB17 · NAMED-ROLES — Closer, Buyer, Roster Keeper (Perplexity Teammates, Genspark, Sierra)
- **Exists:** `manager/run-manager.ts`, `replenishment-agent.ts`, `owner-agent.ts`, C-E crew proposal, C-I lanes.
- **Phases:** P1 role = job + deadline + lanes it may read · P2 each role's Money Found and trust level on its face · P3 shared Team Space thread with real staff · P4 hand-off between roles.
- **D12 FOUNDER-DECISION:** "Your 28 Jul ruling is one Aria with one face. Should named roles appear on screen (Closer, Buyer, Roster Keeper), or stay behind one Aria as labelled jobs ('Aria · closing')?" *(Building behind one face is possible without a decision. Showing them is the question.)*

### MB18 · HOLDOUT-PROOF — the last phases of MOAT-2 (Thanx outcome pricing, Toast's 41%)
- **Exists:** `aria_outcomes` (baseline/7d/30d cents, verdict), `autopilot-outcome.ts`, `open-loops.ts`, `hypothesis/counterfactual.ts`, the M134/M215 rows.
- **Phases (after P1→V20→M134→M215):** P1 matched-baseline selector · P2 measured / observed / modelled label per figure · P3 monthly "what Aria earned you" statement for renewal · P4 per-action-type history ("last 6 times here: +$X").
- **D13 FOUNDER-DECISION:** "To prove a dollar figure, Aria needs comparison days it didn't touch. May Aria **deliberately hold back** a suggestion on some comparable days or customers (a true holdout), or must it only use days that happened to go untouched (weaker proof, no withholding)?"

### MB19 · LEDGER-FLOWS — Klaviyo flows, triggered by the ledger
- **Exists:** `api/campaigns`, `winback-templates.ts`, `automation-agent.ts`, `sms_suppression` + ClickSend inbound STOP, `COMMS-CONSENT-AUDIT.md`, CX offers.
- **Phases:** P1 event triggers produce audience + reason, with no words (buildable once D14 sets consent rules) · P2 margin/stock guard (MB6) · P3 message drafts · P4 post→visit attribution from POS.
- **D14 FOUNDER-DECISION:** "For messages triggered by stock or visit events ('your usual is back'), which consent counts: loyalty sign-up, or an explicit marketing tick? And who writes the words: you per flow, or Aria from your approved templates only?"

### MB20 · ANSWER-LINE — the receptionist that knows the stock (V7 + K1 + K3 + V8 as one sprint)
- **Exists:** MB8 P1 answer functions (once built), `clicksend-inbound` (STOP only), Twilio retired, voice pipeline pieces (M31).
- **Phases:** P1 missed-call → SMS with booking link (V7) · P2 caller matched to loyalty (K1) · P3 calls as demand sensor (K3) · P4 tools-first booking state machine (V8).
- **D15 FOUNDER-DECISION:** "(a) May we add a telephony provider that streams call audio (the standing rule is ClickSend-only)? (b) Do we record or transcribe calls (consent differs by state)? (c) Approve the missed-call SMS wording."

### MB21 · DELIVERY-TO-DOOR — SevenRooms-style recognition of delivery customers
- **Exists:** `third_party_delivery_orders`, `api/delivery/import-csv`, `loyalty/link-identity` tests.
- **Phases:** P1 match by phone/email hash · P2 "orders delivery weekly, never visited" segment · P3 in-person offer draft (MB19 rules).
- **D16 FOUNDER-DECISION:** "May Aria match names and phone numbers from Uber Eats/DoorDash imports to your loyalty members? (This needs a privacy check and each platform's data terms.)"

### MB22 · CLEAR-THE-SHELF — near-expiry or overstock offered first to the regulars who buy it
- **Exists:** `pos_products.expiry_date`, `inventory/waste.ts`, `pos_waste_log`, CX offers route, `pricing-agent.ts`.
- **Phases:** P1 at-risk stock list (expiry × velocity) · P2 the regulars who buy it (MB3 engine) · P3 markdown above a margin floor · P4 offer via the CX app.
- **D17 FOUNDER-DECISION:** "May Aria propose markdowns on near-expiry stock (never below a margin floor you set), offered first to the regulars who buy that item? What is the floor?"

### MB23 · ACCOUNT-NEXT — the land-and-expand money product (Ramp, Airwallex, Zeller, Tyro)
- **Exists:** Phase F M93–M110, M210 PAY-RAIL-DECISION, M211, M212 CAPITAL-1, `financing_opportunities`, MB11 FEE-XRAY.
- **Phases:** the existing Phase F rows, in the order the decision sets. MB adds no new money code.
- **D18 FOUNDER-DECISION:** existing decision #9 (pay rail route) plus "which money product comes first after the fee X-ray: payouts, supplier pay, or a business account via a partner?"

### MB24 · PARTNER-RESALE (decision-only) — the GoHighLevel mechanic
- **D19 FOUNDER-DECISION:** "Do you want an accountant/bookkeeper partner tier, where practices resell Aria to the venues they already advise under their own name? If yes, what's the partner margin?" Code (partner dashboards, multi-business switch) is scoped only after a yes.

### MB25 · HARDWARE-MEMBERSHIP (decision-only) — the Oura / Plaud mechanic
- **D20 FOUNDER-DECISION:** "Do you want Aria to sell a cheap device (fridge probe, count camera or voice pin) bundled with a membership, or stay software-only and integrate third-party sensors?" Maps to M32/M31/G6.

### Conditional decisions raised inside Tier A
- **D1** (MB3): "May staff, not just you, see named regulars and their usual order on the pre-shift brief?"
- **D2** (MB1): "When a rostered shift is paid below the rate on file for that day, should Aria only warn, or block publishing until it's fixed?" (Award source of truth stays decision #3, M165.)
- **D3** (MB1): "When someone calls in sick, may Aria send cover offers to staff directly, or only draft them for you to send?"
- **D4** (MB2): "When a supplier's bank details change on an invoice, should Aria hold that supplier out of any payment export until you confirm by phone?"
- **D5** (MB4, only if the existing stores refuse): "Approve a small table for standing checks?" (Claude-in-chat writes the SQL per RULE 10a.)
- **D6** (MB15, only if needed): "Approve a goals table (V14) for hour-window goals?"
- **D7** (MB7): "Agents see in-stock/out-of-stock only (the default), or exact counts? And may outside agents book or order, behind V19's registration?"
- **D8** (MB8): "The public website chat currently lets the AI state prices and stock to visitors. May we switch those answers to exact lines from your menu data (a customer-facing change)?"
- **D9** (MB13): "If the attack tests show a staff login can reach payroll or bank data through a chat, do we fix it immediately (this changes what staff can see)?"
- **D10** (MB14): "Staff forecast scores: visible to all staff by name, or private to each person and you?"
- **D21** (MB9): "May the staff version of the daily episode show revenue figures, or no money at all?"

---

## 6 · FOUND DURING THIS PREFLIGHT (changes other rows)

1. **⚠ RULE 6, probable live violation, public surface.** `src/app/api/public/widget/chat/route.ts` (lines ~94–166) puts `pos_products.price` and `stock_quantity` into the model's system prompt and instructs it to tell visitors an item is out of stock. RULE 6: "no model output may answer allergen or dietary-safety questions … Same for prices and stock." It reads `stock_quantity`, not the canonical outlet cover. This was read only, not exercised. The fix is customer-facing → **D8**, marked URGENT. `api/public/instore/chat` and `api/widget/chat` were not fully read. MB8's preflight reads them.
2. **The index has no rows for the 19 Dec runs**: SUBSTRATE-1, TRUST-1 and FEEL-1 (`RUN-SUBSTRATE-1.md`, `RUN-TRUST-1.md`, `RUN-FEEL-1.md`; local commits up to `864103d`, branch 6 commits ahead of origin). Add them in the next index-hygiene pass. This plan treats them as existing.
3. **Two rostering engines** (`labour-optimisation-agent.ts` and `aria/agents/rostering-agent.ts`, plus `staff/workforce-brain.ts`) = RULE 16 #4. MB1 P1 must name one canonical forecast before building.
4. **`aria_house_rules` has 0 hits in `src/`.** `house-rules.ts` reads `aria_business_memory`. S1-2 and the M86 paste name a table that may not exist. Their preflight decides.
5. **Cron budget:** the index (line ~33) still says "FULL at 23/23", while CLAUDE.md RULE 4 says 100 on the paid plan. Treat the index line as stale.

---

## 7 · RUN ORDER

```
Tier A (start now, in this order; each parks its own gated phase and moves on)
  MB1 PRICED-ROSTER → MB2 INVOICE-VS-DOCK → MB3 WALK-IN-BRIEF → MB4 ASKED-TWICE → MB5 SHIFT-OPENER
  → MB6 MARGIN-HONEST-PROMOTE → MB8 ONE-ANSWER-ENGINE (P1–P2) → MB7 VENUE-TRUTH-FEED
  → MB12 AU-RULES-GUARD (runs M15) → MB13 SCOPE-WALL → MB11 FEE-XRAY → MB10 PROPOSED-MINI-APPS
  → MB15 POS-GOAL → MB9 DAY-IN-60 → MB14 STAFF-CALL
Tier B (each starts the day its decision is answered)
  MB18 ← D13 (and after MOAT-2's P1→V20→M134→M215) · MB16 ← D11 (after G4/V21) · MB17 ← D12
  MB19 ← D14 · MB20 ← D15 (needs MB8 P1) · MB21 ← D16 · MB22 ← D17 · MB23 ← D18 · MB24 ← D19 · MB25 ← D20
```

*Why this order:* MB1–MB3 each fill a gap a named rival admits to or structurally can't reach, and all three already have most of their engine in the repo. MB4/MB5 turn those engines into the "speaks first" surface, so the opener has true things to say. MB6–MB8 stop Aria from saying false things outward. The rest widen.

*Not in this plan, deliberately (both reports agree):* a generic customer FAQ/DM bot (free from Meta and Google), a separate "agent" price line, and Squaremates-style broad permission scope.
