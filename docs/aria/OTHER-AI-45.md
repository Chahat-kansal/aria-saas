# OTHER-AI-45 — the best of other AIs and rivals, rebuilt on the venue's own ledger

Founder ask (21 Dec 2026): the best features of other AIs and competitors (Square AI, Toast IQ, Lightspeed,
Meta Muse for Small Business, ChatGPT, Gemini, Perplexity, Copilot, Grok, Monday.com-style agent builders,
Deputy, Xero JAX, OpenTable, SevenRooms …), ~45 items, built into Aria. **Founder rule: never copy the
feature — take the mechanic and make Aria's own version, anchored on the ledger (sales, stock, roster,
guests together).**

Sources: `reports/Aria competitor AI update 2026.md` ("Plan changes, ranked", §1–§5),
`reports/Standout tools in serious demand.md` (fourteen mechanics table), `reports/Aria beyond the frontier.md`
(twenty moves). Status was decided by **grepping the code on `main` @ 384ebc5**, not from the reports
(reports here understate what exists — RULE 16 #3).

Status key: **BUILT** = already in `main` (file cited) · **NOW** = built in this sprint (phase cited) ·
**PARK** = not built, with the reason.

| # | Source (their version) | Aria's twist (ledger-anchored) | Status |
|---|---|---|---|
| 1 | Square Squaremates / Toast IQ — drafts actions for one-tap approval | Every action a proposal in Decisions; propose-only types refused by the executor | BUILT — `src/lib/decisions/createDecision.ts`, `src/lib/aria/ask/action-executor.ts` |
| 2 | OpenAI dots / Grok — allow / ask / block per action | Per-tool Use freely / Ask me / Never; send and price tools can never be "freely" | BUILT — `src/lib/aria/permissions/`, Aria's toolkit page (PARITY-10 P4) |
| 3 | Grok Bot — approval cards that expire | Staged chat actions expire after 30 min (`pending_action_expires_at`) | BUILT — `src/lib/aria/ask/strategies/agent-composer.ts`, `pending-action.ts` |
| 4 | Claude/ChatGPT connectors, Muse connectors (Shopify, QuickBooks, Stripe, Canva) | Connector directory + vault + broker; every outside write is a proposal | BUILT — `src/lib/connectors/broker.ts` (PARITY-11) |
| 5 | Square MCP/CLI; "owner's own Gemini/Claude gets read access" | Aria as an MCP server: takings/stock/roster read-only, writes propose-only | BUILT — `src/app/api/public/mcp/` (PARITY-11 P4) |
| 6 | Gemini agent — morning rundown + proactive nudges | Morning brief, grouped decision nudges, weekly recap on the venue clock, opt-in, quiet hours | BUILT — `src/app/api/cron/proactive-tick/route.ts`, `src/lib/aria/proactive/recap.ts` |
| 7 | Muse "talk to it in WhatsApp" / ChatGPT SMS | Text or email Aria from a verified number/address; "YES 4821" approves one non-money decision | BUILT — `src/lib/aria/proactive/inbound.ts` (PARITY-12 P4) |
| 8 | ChatGPT scheduled tasks | "Every Monday 7am send me takings" → standing job at the venue's own hour; drafts never sent | BUILT — `src/lib/aria/proactive/schedule.ts`, `strategies/background-task.ts` |
| 9 | ChatGPT custom instructions / dots rules | Plain-English standing rules + scoped, capped, expiring advance approvals (spend caps) | BUILT — `src/lib/aria/proactive/policy.ts` (PARITY-12 P1) |
| 10 | Perplexity — cited answers; "Teammates" research | Web search with citations; owner's own figures never get a web citation; research mode job | BUILT — `src/lib/aria/research/`, `src/lib/ai/server-tools.ts` (PARITY-RESEARCH) |
| 11 | Claude Artifacts / Replit "vibe doing" | Artifact maker: menus, posters, decks, worksheets from real rows | BUILT — `src/lib/artifacts/` (BRAIN-8) |
| 12 | Claude Skills / Toast configurable agents | Job skills /bas /order /roster /menu /close /reviews as $0 code runners; "save this as a skill" | BUILT — `src/lib/aria/skills/registry.ts`, `taught.ts` (PARITY-10) |
| 13 | ChatGPT memory / projects | Memory with pause/forget; goals that group chats and files | BUILT — `src/lib/aria/memory/`, `src/lib/aria/goals/goals.ts` (PARITY-FEAT-1) |
| 14 | ChatGPT share links / Copilot sharing | Share a chat/document/goal; invite an accountant as viewer/commenter | BUILT — `src/lib/sharing/shares.ts` (PARITY-9) |
| 15 | Gemini Live (63% talk to it) | Voice in/out, hands-busy mode where money still needs the tap | BUILT — `src/lib/voice/`, `src/app/api/voice/` (VOICE-1, PARITY-13) |
| 16 | Gemini/ChatGPT photo input | Docket photo → propose-only stock receipt; shelf photo → proposed count | BUILT — PARITY-3 P1 (`src/lib/aria/input/`) |
| 17 | Monday.com / Muse agent builder | Describe an agent → spec card → approve → saved overlay | BUILT (composer) — `src/lib/aria/agents/composer.ts`; **extended NOW (#34)** |
| 18 | Employment Hero pay check / Deputy AI rosters | Roster priced against the award BEFORE publish; Deputy says it can't use sales/labour cost | BUILT — `src/lib/staff/roster-price.ts`, `roster-price-ledger.ts` (MB1) |
| 19 | Deputy — sick cover | Cover suggestions priced by the award engine | BUILT — `src/lib/staff/roster-cover.ts` |
| 20 | Xero Bill Protection — changed bank details | Supplier bank-detail change hold + scam check | BUILT — `src/lib/security/pay-safe.ts`, `src/lib/inventory/supplier-payment-details.ts`, `/dashboard/scam-check` |
| 21 | Xero (can't see the dock) — invoice checks | Invoice vs what actually arrived: short deliveries + price creep | BUILT — `src/lib/inventory/invoice-dock-review.ts`, `invoice-price-creep.ts` |
| 22 | Xero JAX Cash Flow Actions | Cash-flow verdict on real takings and expenses | BUILT — `src/app/dashboard/cash-flow/verdict.ts` |
| 23 | RBA fee transparency — card-fee audit after the surcharge ban | Card cost vs item impact + a surcharge proposal | BUILT — `/dashboard/surcharge-ban`, `src/lib/aria/compute/surcharge-policy.ts` |
| 24 | Toast IQ — 86 / confirm-to-act price changes | Price changes are propose-only; executor refuses | BUILT — `action-executor.ts` propose-only gate |
| 25 | Copilot/ChatGPT accessibility & ⌘K | ⌘K finds old threads; shortcut sheet; reduce motion | BUILT — PARITY-15A |
| 26 | Toast/Square charts from Q&A | Charts + follow-up chips stored with every answer | BUILT — PARITY-2A P1 |
| 27 | ChatGPT "regenerate" / thumbs | Ask again with versions kept; 👍/👎 that reaches the next turn | BUILT — PARITY-2A P3, FEEDBACK-LEARN-1 |
| 28 | Missed-demand / OpenTable demand capture | Missed-demand log ("asked for X, didn't have it") | BUILT — `/dashboard/missed-demand` |
| 29 | Toast slow-day tools | Slow-day analysis page | BUILT — `/dashboard/slow-day` |
| 30 | **Thanx pay-on-outcome / Toast "41% less overtime" (proof)** | **Money Found**: "what changed after the things you approved", from the ledger's own before/after rows, each figure labelled *observed, not a controlled test*; unknown when not measurable; never summed across unlike metrics | **NOW — P1** (`/saved`, "how much has Aria saved me?") |
| 31 | **SevenRooms pre-shift guest brief** (booked tables only) | **Walk-in regulars brief from the POS**: who usually comes on this weekday, their usual order, days since last visit — works for a café with no bookings | **NOW — P1** (`/regulars`) |
| 32 | **Toast configurable agents ("flag odd voids") + "the owner's complaints become watchers"** | **POS-event triggers from chat**: "when oat milk drops below par, tell me" / "tell me if voids go over 5 today" → a watcher on the real stock and sales rows, checked every hour | **NOW — P2** |
| 33 | **Gemini in Workspace side panel / Copilot "this page"** | **Ask Aria Anywhere knows the record**: the floating Ask on a staff or product page sends that record (by id, re-read server-side) — not a screenshot, not the page name | **NOW — P3** |
| 34 | **Perplexity Teammates / Genspark named 24/7 roles / Monday agent builder** | **Named roles that work venue hours**: "hire a closer / buyer / roster keeper" → a named standing agent that runs the real job skill at the venue's hour and leaves the result (drafts never sent) | **NOW — P4** |
| 35 | **Muse "give it a goal"** | **The goal is a POS number with measured progress**: revenue / average sale goals show progress from completed sales in the goal period; other metrics say *unknown* and why | **NOW — P5** |
| 36 | **Muse goal → plan → campaign (approve before send)** | **Goal-driven campaign draft**: from a measured goal, a campaign draft for the goal's gap lands in Decisions; approving saves it as the plan — nothing is sent | **NOW — P5** |
| 37 | **Muse "agent speaks first" (26.8% of sessions)** | **Opens on the shift clock** with ONE ledger-backed item (pre-open: today's regulars / low stock; after the rush: decisions waiting; close: `/close`) with a one-tap action | **NOW — P6** |
| 38 | ATO benchmarks / peer benchmarks | "You vs cafés your size" from ATO ranges | PARK — cost of sales needs real costs (73/106 products have cost = price × 0.4, KILL-FAKE-COSTS first); labour % needs a canonical labour-cost helper decision |
| 39 | Clover AEO / OpenTable AI referrals / UCP food profile | Venue-verified feed (menu, stock, hours) that consumer agents read | PARK — public, unauthenticated surface + UCP spec not released until 7 Jan 2027; needs a founder yes on what is published |
| 40 | Sadie / SevenRooms / Beside — missed-call rescue | Phone answer grounded in live stock, logged as a sale opportunity | PARK — telephony provider + consent decisions open; call recording stays OFF |
| 41 | Kalshi — yes/no forecasts | Staff forecast game ("beat 180 covers?"), no money stakes, scored against the POS | PARK — staff-facing surface + staff data; needs a founder yes (people/personal data) |
| 42 | Microdramas — 60-second episode | 60-second daily "episode" of yesterday's numbers | PARK — the weekly recap with Listen (PARITY-12) covers the format; daily audio adds TTS spend with no measured demand |
| 43 | Squaremates Apps / ChatGPT Sites | Aria proposes a mini-app after a routine is repeated three times | PARK — needs an action-repeat detector over aria_ai_calls/turns + Custom Features has 0 rows in use; own sprint |
| 44 | Multi-user threads (ChatGPT/Claude team chats) | Staff + owner in one Aria thread, role-scoped | PARK — authorisation decision (PARITY-9 parked role-scoped Ask; Square's day-one leak shows why) |
| 45 | V21 / "earn autonomy through probation" (nobody ships it) | Earned-autonomy ladder per action type | PARK — authorisation + money; needs a founder decision on what may ever auto-run |
| 46 | Toast/Square live sales view | "Live view" of today's trading | BUILT — `src/app/api/aria/live-intelligence/route.ts`, `src/lib/aria/live-monitor.ts` |
| 47 | ADM disclosure (OAIC, 10 Dec 2026) | Privacy-policy paragraph generated from the features switched on | PARK — legal wording on a customer-facing page; needs a founder/legal yes |
| 48 | ACMA SMS sender ID register | Register the sender ID during onboarding | PARK — an account/registration action outside Aria (ClickSend account), founder-owned |

**Totals:** 29 already built · 8 built now (#30–#37) · 11 parked. Numbers moved from missing to built: **#30–#37**.
