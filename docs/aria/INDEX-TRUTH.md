# The true state of the mega sprint index (checked against the code 26-27 Dec 2026)

Read this before starting any row. The index itself says "not started" for many rows that are live. DONE = built, reachable, tested on paper. PART = what is missing is said. GATED = needs the founder. Verdicts come from code searches and run logs, not from use.

**Claims (1 Jan 2027):** M15 and M16 were each built twice by two chats. To stop that: the chat that starts a row writes it here FIRST, on `main`. Taken by the team-portal chat: M24 (branch m24b), M66, M62, M82-2, M85-2, M87-2, M55, M222, M224, M180, M277, M116 (all on branch ms-1); also built, same push: M107, M108-2, M95, M104e, M108c, M93, M187, MB6, M34, V6, M109, M100, M93d. Live 1 Jan 2027. Being built now in the same chat (ms-orders, ms-works), batch ten: turned-down online orders, M93f, M102c, M89-2, M83-2, M104c, M193; M40-2, M50, V19, V22, S4-2, MB10, M272, MB9, M180f. Built, batch nine, live 3 Jan 2027 with the founder's yes: M115, M124, M125, M265, M268, M269, M76, INV-STOCK-BASELINE, M127, P2, MB11, M80-2, M280, M104b, M104d; V14, MB15, V20, S5-2, M11P2, M11P4, MB4, G5, S8a, S2-2, S3-2, C-D5, V13, AR-4, M154. Built, batch eight, live 2 Jan 2027 with the founder's yes: M204, M180b, M180d, M208 (home page), M282, MB8, V8, M93h, V10, V16, M97e, MB3; M146, MB13, V2, V12, M11P3, G3, S8c, M248, C-D7, MB12, S1-2, M209, M216, M186. Built, batch seven, live 2 Jan 2027 with the founder's yes: M28, M94, M110 (lender pack), M122, M214, M56, M45, M46, M49, M51, M35, M133, M137, M138, M148, M194, M195, M196. Built, batch six, live 2 Jan 2027 with the founder's yes (with VERCEL-SPEND-2): M57, M56a, M63, M78, M92 (one customer's data), M82, M88, M89, M53, M30, M87, M90-2, M91-2. Live 2 Jan 2027, batch five (with CALM-1 and BUILD-MEM-4): M80, M77, M112, M99, M188, M90, M140, M217, M267. Live 2 Jan 2027, batch four (with M24 phases 0 to 2 and STALL-1): M96, M95b, M129, M130, M54, M102b, M84-2, M97d, M97f, M97g, M150, M180c, M180e, M169. Live 1 Jan 2027, batch three: M33, M276, M123 (grams and ml wait for database drafts 20 and 33), M103, M198, M199.

**Claim (2 Jan 2027):** STALL-2, why the sign-in check gets stuck, Live 2 Jan 2027. See RUN-STALL-2.md.

**Claim (2 Jan 2027):** STOCK-PROOF, M115, M124 and M125, Live 2 Jan 2027. See RUN-STOCK-PROOF.md.

**Claim (2 Jan 2027):** RECIPE-COST, what a recipe costs (M123, M124), Live 2 Jan 2027. See RUN-RECIPE-COST.md.

**Claim (2 Jan 2027):** SALES-SPEED, how fast things sell now (M115), Live 2 Jan 2027. See RUN-SALES-SPEED.md.

**Claim (2 Jan 2027):** SHOP-WALL, M81, every route refuses another shop, Live 2 Jan 2027. See RUN-SHOP-WALL.md.

**Claim (2 Jan 2027):** ROLE-WALL, M91, what an owner, manager and cashier may each open, Live 3 Jan 2027. See RUN-ROLE-WALL.md.

**Claim (3 Jan 2027):** OWNER-ONLY (M91), connecting accounts and the prepaid bonus are the owner's, Live 3 Jan 2027. See RUN-OWNER-ONLY.md.

**Claim (3 Jan 2027):** TILL-STALL and RECIPE-WEEK, the till when the server is slow and the week's margin on a recipe, being built on branch till-stall.

**Claim (2 Jan 2027):** BEAT-THEM-1, table shuffle, rain plan, markdown that learns, opt-in shops like yours (MOAT-4, and the discount half of MB22), Live 3 Jan 2027 with the founder's yes. Making room by itself waits for database draft 36. See RUN-BEAT-THEM-1.md.

**Claim (2 Jan 2027):** BEAT-THEM-1, table shuffle, rain plan, markdown that learns, opt-in shops like yours (MOAT-4, and the discount half of MB22), Live 3 Jan 2027 with the founder's yes. Making room by itself works since BEAT-THEM-3 (3 Jan 2027). See RUN-BEAT-THEM-1.md.

## Phases A to E

| id | name | verdict | proof | missing | size | db change |
|---|---|---|---|---|---|---|
| M15 | PAYDAY-SUPER-1 | PART | src/lib/staff/pay-extras.ts (superDueDate, on pay runs) | Daily super owed from rostered hours, the cash-flow effect, and money to set aside | M | no |
| M16 | ADM-DISCLOSURE-1 | PART | src/app/privacy/page.tsx section 3 | Statement naming which decisions are automated, what data they use, and how a person reviews them | S | no |
| M19 | BRAIN-3 | PART | src/lib/aria/ask/pipeline/features.ts; RUN-MIND-1.md | Two classifiers and the regexes remain; most questions now skip them for one model | M | no |
| M21 | ZOD-BOUNDARY | PART | RUN-M21-B6.md; src/lib/api/route-input-grandfather.json | About 178 bodies and 200 query readers still listed; mostly deliberate skips | M | no |
| M22 | POS-STORE | DONE | RUN-M22.md; src/lib/pos/terminal-store | - | - | no |
| M23 | REACT-QUERY | PART | RUN-M23.md; src/lib/query/raw-fetch-grandfather.json | Cache and wall exist; 1,673 raw calls in 512 files not moved | L | no |
| M24 | INNGEST-SPINE | GATED | DURABLE-ENGINE-DECISION.md; src/app/api/inngest/route.ts | Founder decision: Vercel Workflows (recommended, no new account) or Inngest with its two keys | L | no |
| M25 | NEXT-15 | NONE | package.json (next ^14.2.35, react 18.2.0) | The whole upgrade | L | no |
| M26 | PROMPT-CACHE-1 | DROPPED | src/lib/aria/providers/anthropic.ts (cache_control) | Superseded by caching already in the main provider; only peak warming never built | S | no |
| M27 | COMMAND-PALETTE | DONE | src/components/aria/AriaCommandBar.tsx; RUN-PARITY-15A.md | - | - | no |
| M28 | STATUS-STRIP | DONE (batch seven, RUN-MS-TODAY) | src/app/api/owner/today/route.ts (phone home only) | Always-on strip on dashboard and till; sales against forecast; next delivery | M | no |
| M29 | MODEL-ROUTER | DONE | src/lib/ai/outbound.ts, src/lib/ai/personal.ts, src/lib/aria/jobs.ts | Names, addresses, birthdays and pictures still go to the model (RUN-M29.md) | - | no |
| M30 | BREAKAGE-PRELOAD | PART | src/lib/loyalty/preload.ts; src/app/api/loyalty/preload | Wallet exists; no owner view of idle balances and no use-it campaign | M | no |
| M31 | VOICE-COUNTER | GATED | RUN-VOICE-1.md | Key: DEEPGRAM_API_KEY; hands-busy mode is built but hidden without it | S | no |
| M32 | FRIDGE-SENSORS | GATED | no temperature code in src | Founder: choose and buy a sensor brand; then readings, alerts and records | L | yes |
| M33 | FOOD-SAFETY-322A | PART | src/app/api/compliance/route.ts; src/app/api/training/starter-library/route.ts | Only certificates and training tracked; no daily temperature, cleaning or cooling records, or inspector export | M | yes |
| M34 | CLOSE-THE-DAY | PART | src/app/pos/end-of-day/page.tsx; src/app/dashboard/cash-up/page.tsx | Card settlement, invoices, roster hours and temperature logs are not in one signed record | M | yes |
| M35 | VENUE-MEMORY | DONE | src/lib/aria/memory/fade.ts; RUN-MS-AGENTS.md | Memories fade, are asked about and link; nothing is deleted without the owner | M | no |
| M36 | GENERATIVE-UI | PART | RUN-PARITY-7-8.md; src/components/aria/ToolAppFrame.tsx | Mini-apps and approval cards work in Ask, not inside other screens | L | no |
| M37 | ON-DEVICE-TIER | PART | src/lib/ai/nano.ts (used only in GeneralTab.tsx) | Only a product-description helper; no on-device receipt sorting or removal of personal data | L | no |
| M38 | CASHFLOW-PACK | GATED | no lender pack in src | Founder: choose a licensed Australian lender and confirm legal position | L | yes |
| M39 | ESL-1 | GATED | src/app/pos/shelf-tickets/page.tsx (paper only) | Founder: choose an electronic shelf label brand and its account | L | yes |
| M40 | PROVENANCE-LEDGER | DONE | RUN-TRUST-1.md; src/lib/aria/figure-receipt.ts | - | - | no |
| M40-2 | ASK-WORKS-3 | PART | src/app/api/owner/jobs/[id]/route.ts (stop, change) | No pause and resume, saved checkpoints or parallel helpers; durable parts depend on M24 | L | no |
| M41 | ASK-INPUT | DONE | RUN-PARITY-3-13.md; src/lib/aria/attach-accept.ts | - | - | no |
| M42 | ASK-DELIVERABLES | DONE | RUN-BRAIN-8.md; src/lib/artifacts/artifacts.test.ts | - | - | no |
| M43 | ASK-MEMORY | DONE | RUN-PARITY-FEAT-1.md; src/app/dashboard/aria/memory | - | - | no |
| M44 | ASK-ARTIFACTS | DONE | RUN-BRAIN-8.md; src/components/aria/DocPane.tsx | - | - | no |
| M45 | ASK-AGENT-BUILDER-1 | DONE | src/lib/aria/agents/gallery.ts, events.ts, knows.ts; RUN-MS-AGENTS.md | Nine ready-made agents; starts on low stock, new review or supplier bill; what each may use | M | no |
| M46 | ASK-AGENT-BUILDER-2 | DONE | /owner/[slug]/agents; src/lib/aria/agents/job-scope.ts, spend.ts, versions.ts, practice.ts; RUN-MS-AGENTS.md | Practice run, history, monthly limit and versions, no database change | M | yes |
| M47 | ASK-POLISH | DONE | RUN-PARITY-15A.md; RUN-ASK-MOBILE-3.md; RUN-PARITY-10.md | - | - | no |
| M48 | ASK-MCP-CLIENT-1 | DONE | RUN-PARITY-11.md; src/lib/connectors/vault.ts | - | - | no |
| M49 | ASK-MCP-CLIENT-2 | DONE | src/lib/connectors/tool-guard.ts, broker.ts; RUN-MS-AGENTS.md | Changed tools are paused until looked at; daily limit per tool | S | no |
| M50 | ASK-MCP-SERVER-1 | PART | src/app/api/public/mcp/route.ts; src/lib/connectors/mcp-server.test.ts | Works with revocable keys; standard sign-in (OAuth) for outside AI apps is missing | M | no |
| M51 | ASK-MCP-SERVER-2 | DONE | src/lib/connectors/mcp-usage.ts; /dashboard/settings/connections/developer; RUN-MS-AGENTS.md | Calls per key and the last 50 calls | S | no |
| M52 | ASK-VERIFIER-PLACEMENT | DROPPED | RUN-BRAIN-1-3.md; RUN-MIND-1.md | Superseded by one verifier and one model; the council no longer answers first | - | no |
| M53 | ASK-CHATTER | NONE | no record strip in src; only src/components/aria/AskAboutLink.tsx | History, explanation and outcome strip on each product, customer, supplier and order | L | yes |
| M54 | ASK-KANBAN-APPROVAL | PART | src/components/aria/ApprovalsList.tsx | One dollar total over a list; no columns with a total each | S | no |
| M55 | ASK-ANYWHERE | PART | src/components/aria/AskAboutLink.tsx (staff page only) | Link missing on products, customers and suppliers; no select-and-ask on figures | S | no |
| M56 | ASK-HABIT-TILES | DONE (batch seven, RUN-MS-TODAY) | src/app/dashboard/aria/live; src/lib/artifacts/live | Live tiles exist on their own page; not on Home, not pinned from repeated questions | M | no |
| M53-2 | TZ-RAIL-1 | PART | src/lib/date-au.ts; src/lib/business-time-rail.test.ts | Resolver done; a late-night venue cannot set when its day ends | M | yes |
| M54-2 | TZ-RAIL-2 | NONE | only mention is the index | The date-column audit and list of wrong ones | M | yes |
| M55-2 | LOC-1 | PART | src/app/api/onboarding/submit/route.ts | State, postcode and map position saved; suburb goes into city, and older businesses are not filled | S | no |
| M56a | POS-LINE-NO | PART | scripts/db-shape/schema.json (unique sale_id, line_no); src/lib/pos/create-sale.ts | Index is live; ordinary sales do not send line_no, only open bills do | S | no |
| M56-2 | POS-IDEM-1 | DONE | src/lib/pos/create-sale-retry.test.ts; migration 20260601000004 | - | - | no |
| M57 | POS-ATOMIC-1 | NONE | src/lib/pos/create-sale.ts (separate writes; voids on failure) | One database function that writes sale, lines and payments together | L | yes |
| M58 | EJ-1 | NONE | no journal in src or migrations; only pos_audit_log | Tamper-evident append-only sale journal and daily export | L | yes |
| M59 | EJ-2 | NONE | no journal in src | On-device copy; needs M58 | M | no |
| M60 | OFFLINE-SPINE-0 | DROPPED | RUN-POS-1.md; public/till-sw.js; src/lib/pos/unsaved-sales.ts | Superseded by the till's own offline store; no sync product was needed | - | no |
| M61 | POS-OFFLINE-1a | DONE | RUN-POS-OFFLINE-1a.md; src/lib/pos-offline.test.ts | - | - | no |
| M62 | POS-OFFLINE-1 | PART | RUN-POS-1.md; src/components/pos/TillOffline.tsx | Till opens and sells offline; opening or closing the register offline, and member prices, do not work | M | no |
| M63 | CHAOS-1 | PART | src/lib/pos/unsaved-sales.test.ts | No CI test that sells offline, reconnects and counts each sale once | S | no |
| M64 | SLO-1 | NONE | no status page or target in src | Sale-save success target, measure and public status page | M | yes |
| M65 | POS-DRIFT-1 | PART | migration 20260817_tombstone_dead_stocktake_twin.sql | Only the stocktake twin is marked; the other empty twins remain | S | yes |
| M66 | POS-HARDWARE-1 | PART | src/lib/pos/escpos.ts; POS-GAP-2026-12-23.md B13, B14 | Drawer code has no caller; printer chosen again each time; no kitchen printer; needs a real-device test | M | no |
| M67 | CI-FIXTURE-1 | PART | RUN-MS8.md phase 5 | Fixture is fixed; e2e-local was still red at its last recorded run (current state not checked) | M | no |
| M68 | READ-CONSISTENCY-1 | DONE | src/lib/supabase-fresh.ts; supabase-fresh.test.ts | - | - | no |
| M69 | ALERT-1 | GATED | src/app/api/cron/aria-health-monitor/route.ts; src/lib/monitoring/alert.ts | Founder: set ALERT_EMAIL, ALERT_PHONE or ALERT_WEBHOOK (whether already set is unverified) | S | no |
| M70 | RELY-TOURS | PART | scripts/phone-pass/*-flow.mjs; scripts/portal-bars | Flows run by hand on a pretend database, not automatically in CI | M | no |
| M71 | RELY-INERTNESS | DONE | src/app/api/cron/inertness-scan/route.ts (in vercel.json); inertness.test.ts | - | - | no |
| M72 | RELY-STAGING | NONE | no staging or preview check in src | A test copy that cannot send messages or charge cards | M | no |
| M73 | RELY-SIBLING | PART | scripts/canon-rail-guard.ts | Guards for known bug shapes only; no general same-fix-elsewhere check | S | no |
| M74 | CANON-MIGRATE-3 | PART | scripts/canon-rail-guard.ts (inline-business-id-resolver) | New copies are blocked; about 232 API files still define their own | L | no |
| M75 | CANON-BUCKET-B | NONE | no decision doc or run log | A decision for each shape of handler that behaves differently | L | no |
| M76 | CANON-REVENUE | PART | src/lib/aria/revenue-snapshot.ts; canon-rail-guard neq-voided-filter | About 15 files still match the old filter (includes tests) | S | no |
| M77 | CANON-HEALTH | PART | src/lib/aria/health-inputs.ts; src/lib/aria/business-brain.ts | Health score still worked out more than one way, one by the model; no guard | M | no |
| M78 | SCHEMA-STAMP | PART | src/lib/pos-offline.ts (adaptLegacyQueuedSale) | Old queued sales are read by shape; no version number on any queue | S | no |
| M79 | SEC-X4-1 | DONE | RUN-FIX-AUTHZ-SWEEP-1.md; RUN-FIX-SECURITY-LEFTOVERS-1.md | - | - | no |
| M80 | SEC-TOKENS | PART | src/app/api/integrations/xero/callback/route.ts; kounta/callback/route.ts | Xero and Kounta tokens still saved unencrypted; the vault exists and is unused there | M | no |
| M81 | SEC-RLS-DOOR | PART | src/lib/api/authz-shape-rule.test.ts; src/lib/security/tenant-isolation.test.ts | Guards catch known shapes; not every route is proven to refuse another business | L | no |
| M82 | SEC-LIMITER | PART | src/lib/rate-limit.ts; src/lib/api/with-rate-limit.ts (no callers) | Risky helper is unused but still there; open or closed on failure not decided per route | S | no |
| M83 | AUTHZ-EJ | NONE | no journal exists | Depends on M58 | S | yes |
| M84 | SEC-PERMISSION-ORDER | PART | src/lib/aria/proactive/policy.ts (deny first) | Only Aria's rules follow and state it; no single order for staff, screens and database | S | no |
| M85 | ACTION-GATEWAY-1 | PART | src/lib/aria/ask/executor-chokepoint.test.ts | Ask and Works share one gate; council and other agents write by other paths | L | no |
| M86 | HOUSE-RULES-1 | DONE | RUN-PARITY-12.md; src/lib/aria/proactive/policy.test.ts; src/app/owner/[slug]/autopilot | - | - | no |
| M87 | HOUSE-RULES-2 | PART | src/lib/aria/feedback/rule-proposals.ts | Rules proposed from thumbs-down only, not from how the owner settles an exception | M | no |
| M88 | SECRETS-DISCIPLINE | PART | src/lib/connectors/broker.ts (secrets removed, one audit row per call) | Reading a secret from the vault is not itself logged | S | no |
| M89 | REVERSIBILITY-MATRIX | PART | src/lib/aria/works/capabilities.ts (reversible flag) | Covers Works actions only; no list for every agent and connector action | S | no |
| M90 | UNDO-WINDOW-1 | PART | src/lib/aria/ask/action-rollback.ts; src/components/aria/AuditLogCard.tsx | One-hour undo for price, stock and product-mark changes only; promotions, rosters and others cannot | M | no |
| M91 | PERMISSION-MATRIX | PART | src/lib/pos-permissions.ts; src/lib/staff/team3-permissions.test.ts | Till and team permissions are separate; no one owner, manager and cashier table | M | no |
| M76-2 | SS-2 | GATED | RUN-MS12.md; src/lib/billing/webhook-guards.ts | Founder: create Stripe products, prices and webhook, then set the keys | M | no |
| M77-2 | SS-3 | PART | src/lib/billing/enforce.ts; enforce-limits.ts (off); Sidebar.tsx | Only a handful of routes check the plan; lapsed accounts keep everything; limits switched off | M | no |
| M78-2 | SS-4 | DONE | src/lib/aria/usage-breakdown.test.ts; src/app/dashboard/settings/ai-usage | - | - | no |
| M79-2 | SS-5 / TT | GATED | src/app/api/billing/portal/route.ts; src/app/dashboard/billing/page.tsx | Same Stripe setup as SS-2; the button and portal call exist | S | no |
| M80-2 | BRAND-TIER | NONE | src/components/pos/Receipt.tsx line 631 | "Powered by Aria" is fixed on every plan; nothing checks the plan | S | no |
| M81-2 | PP-ONBOARD-1 | DONE | src/app/onboarding/page.tsx; e2e/onboarding.spec.ts; RUN-MS14.md | - | - | no |
| M82-2 | PP-LOGO | NONE | src/app/onboarding/page.tsx (no logo field); nothing in src writes businesses.logo_url | Logo upload at sign-up and in settings; shape detection. Share, menu and customer pages already read the logo | S | no |
| M83-2 | BRAND-KIT-1 | PART | src/app/api/pos/menu-config/route.ts; RUN-PARITY-7-8.md | Colours apply to menus and Aria's documents only; not receipt, loyalty, booking or till | L | no |
| M84-2 | BRAND-KIT-2 | NONE | no monogram code in src | Initials logo for shops without one | S | no |
| M85-2 | POS-BRAND-1 | PART | src/app/pos/display/page.tsx; src/components/pos/Receipt.tsx | Customer screen and receipt still show Aria's name; shop logo not on the till | S | no |
| M86-2 | POS-BRAND-2 | DONE | src/app/pos/display/page.tsx; src/lib/pos/display-mode.test.ts | - | - | no |
| M87-2 | LOY-NAME-FIX | PART | src/app/api/loyalty/branding/route.ts; src/app/api/loyalty/auth/route.ts | Name still falls back to "Aria Rewards", also in the code text and email customers get | S | yes |
| M88-2 | BEZEL-KIT | GATED | no print file in repo | Founder: approve a design and choose a printer | S | no |
| M89-2 | QQ-MIGRATION | PART | src/app/dashboard/import-data/page.tsx; src/app/api/customers/import/square | File imports exist; no guided whole-shop move with a before-and-after check | L | no |
| M90-2 | RR-HELP | PART | src/components/SpotlightTour.tsx | First tour only; no searchable help or how-to on each screen | M | no |
| M91-2 | UU-SUPPORT | PART | src/app/dashboard/support/page.tsx; src/components/dashboard/next/areas.ts | Page works; linked only from the new menu, not the classic one; no test found | S | no |
| M92 | VV-AUDIT-PRIVACY | PART | src/lib/aria/privacy/retention.ts; src/app/api/account/export | Removing one customer's data everywhere is missing; keep-periods delete nothing until the founder approves | M | no |

## Phases F to N

| id | name | verdict | proof | missing | size | db change |
|---|---|---|---|---|---|---|
| M93a | PAY-LOCK-NOW | GATED | No clone/Connect code in src; platform identity exists in src/lib/cx/resolve-cx-customer.ts | Founder: open Stripe Connect. Then saved card at platform, charged per venue | L | yes |
| M93b | PAY-PRELOAD-LINE | DONE | src/lib/loyalty/preload.ts; src/lib/pos/create-sale.ts (spendPreload takes the venue id) |  | S | no |
| M93 | MONEY-TRUTH-1 | PART | src/app/api/finance/overview/route.ts; src/app/dashboard/cash-flow/page.tsx; dashboard/profit-leaks | Cash-days counter; today's profit after wages, GST and rent as one figure | M | no |
| M93c | MONEY-0-TAPTOPAY | GATED | docs/aria/POS-GAP-2026-12-23.md row 13 | Founder: card provider account and reader. Till cannot send the amount to a terminal | L | no |
| M93d | MONEY-0-CONNECT | GATED | grep: no accounts.create or accountLinks in src | Founder: turn on Stripe Connect. No onboarding built | L | yes |
| M93e | RECONCILE-3WAY | PART | src/lib/pos/daily-money-check.ts (till v bank v Xero, names the gap) | Card settlement leg; needs terminal data. Bank and Xero legs need their keys | M | no |
| M93f | PAYID-SURFACE | PART | src/app/[slug]/cart/CartClient.tsx shows the shop's PayID | Matching the incoming transfer to its order from the bank feed | M | no |
| M93g | PAYTO-RAIL | GATED | grep: no PayTo code | Founder: PayTo provider account | L | yes |
| M93h | TRADING-RECORD | NONE | grep: no trading record | Whole document: verified sales history PDF for landlord or supplier | M | no |
| M94 | MONEY-BANK-1 | DONE (batch seven, RUN-MS-TODAY) | src/app/dashboard/cash-flow/BankTab.tsx; src/app/dashboard/finance/page.tsx | Spendable today; one money in/out feed filtered by source and outlet | L | no |
| M94b | MONEY-ACCOUNTS | PART | src/app/dashboard/cash-flow/BankTab.tsx lists linked bank accounts | Payout routing per account; needs Connect | M | yes |
| M94c | MONEY-NARRATE | DONE | src/app/dashboard/cash-flow/verdict.ts; api/aria/cash-commentary |  | S | no |
| M95 | ANNOUNCE-1 | NONE | grep: speech only in kiosk, minute and voice mode | Spoken alert at the till on void, big discount, refund, no-sale drawer | S | no |
| M95b | ANNOUNCE-CLOSE | PART | src/components/aria/DailyMinute.tsx ("Play today's minute") | Not on the till's close page; not end-of-day content | S | no |
| M96 | ANNOUNCE-2 | NONE | src/lib/push/notifyOwner.ts exists; no sale-attributed push found | Quiet "Maya took $84" stream on owner phone | S | no |
| M97 | CX-PAY-1 | PART | src/app/[slug]/scan; src/app/[slug]/wallet; api/loyalty/redeem-scan | Paying a till bill from the phone; saved card (needs Connect) | L | yes |
| M97b | CX-PAY-WALLET | PART | src/app/loyalty/wallet; src/lib/loyalty/wallet-pass.ts (APPLE_PASS_SIGNED = false) | Never-pooled wording; Apple pass signing certificate | S | no |
| M97c | CX-PAY-ORDER | DONE | RUN-CX-APP-2; RUN-ONE-MENU |  | M | no |
| M97d | CX-PAY-REWARDS | PART | RUN-CX-APP-2 (visit card, scratch panel); src/app/[slug]/rewards | This week's challenge | S | no |
| M97e | CX-PAY-RECEIPTS | PART | src/app/[slug]/history; src/app/receipt/[sale_id] | One receipt list across venues | M | no |
| M97f | CX-PAY-NEARBY | PART | src/app/community/discover; api/loyalty/directory | Not in the customer's wallet or shop app | S | no |
| M97g | CX-PAY-REFER | PART | src/app/loyalty/[business_id]/signin/page.tsx; api/loyalty/referral-link | No "bring a friend" in the main customer app /[slug] | S | no |
| M98 | CX-PAY-WEDGE | GATED | Needs M97 pay-by-phone | Founder: approve who funds the counter discount | M | no |
| M99 | CHARGEBACK-1 | NONE | grep: "dispute" is only split bills and invoices | Evidence pack from sale, receipt and order tracking | M | no |
| M100 | PAYLINK-1 | PART | src/app/invoice/[id]/page.tsx; src/lib/pos/invoice.ts (RUN-POS-1 6) | Pay-now card link on invoices; standalone payment links; PayTo | M | no |
| M101 | SETTLE-1 | GATED | No Connect code | Founder: Stripe Connect | L | yes |
| M102 | BNPL-1 | GATED | grep: no Afterpay or Zip checkout code | Founder: turn on Afterpay/Zip in Stripe; accept credit-law position | S | no |
| M102b | RADAR-1 | NONE | grep: "radar" is a marketing plan, not Stripe | Fraud warnings on online orders from Stripe webhooks | S | no |
| M102c | CHECKOUT-EMBED | PART | public/widget.js; src/app/store/[slug] | Shop can link out; no embedded checkout | M | no |
| M102d | SURCHARGE-BAN | DONE | RUN-M14; src/app/dashboard/surcharge-ban; RUN-POS-2 item 2 |  | S | no |
| M102e | REFERRAL-FIN | GATED | src/app/dashboard/financing | Founder: funding or insurance partner and legal check | M | no |
| M103 | HOUSE-1 | PART | src/app/dashboard/customer-tabs/page.tsx (limits, statements) | Till cannot charge a sale to the account; no ledger or payment-received entry | M | yes |
| M108 | COMPETITOR-PRICE-1 | PART | src/lib/aria/market-prices.ts; cron dispatch/h15 | Search-price provider; refresh skips shops that never scanned; hit rate unmeasured | M | no |
| M108b | PRICE-LANES | NONE | RUN-PARITY-14-15 browser helper is for supplier sites only | Affiliate feeds and crawler; browser lane needs BROWSERBASE or STEEL key | L | no |
| M108c | PRICE-OUTPUT | PART | src/lib/inventory/invoice-price-creep.ts (cost rises) | "Cost fell, price has not moved" card; margin view beside competitor price | S | no |
| M104b | PRICE-PIXELS | NONE | src/lib/aria/input/shelf-vision.ts counts stock, not prices | Reading product and price from a screenshot | M | no |
| M104c | PRICE-RITUAL | NONE | grep: none | Monday price check over the owner's saved tabs (Canopy part) | M | no |
| M104d | PRICE-SHELF-CAM | NONE | src/lib/aria/input/shelf-vision.ts counts only | Photo of competitor's shelf turned into prices | M | no |
| M104e | PRICE-PRODUCT-TAB | NONE | src/app/pos/products/[id]/page.tsx has no competitor section | Competitor price tab per product; separate /pos/competitors page exists | S | no |
| M105 | LAYBY-1 | DONE | RUN-POS-2 item 3; src/lib/pos/layby.ts |  | S | no |
| M106 | RETURN-1 | DONE | RUN-POS-1 1-2; src/lib/pos/return-engine.ts; components/pos/ReturnModal.tsx |  | S | no |
| M107 | PRICE-1 | PART | RUN-POS-1 5; src/lib/pos/due-prices.ts; src/app/pos/price-lists | Till never reads price lists, price sets or customer-group prices | M | no |
| M108-2 | PROMO-1 | PART | src/lib/pos/discount-engine.ts; src/lib/pos/till-promo.ts | Member prices are set in Loyalty but the till ignores them | S | no |
| M109 | MONEY-2 | PART | src/app/dashboard/invoices/page.tsx; api/invoices/reminder; cron/mark-overdue | Timed chase sequence; each reminder is by hand. Founder: credit-law check | S | no |
| M110 | MONEY-3 | DONE (batch seven, RUN-MS-TODAY) | src/app/dashboard/bas; src/app/pos/reports/bas; src/app/api/pos/xero-sync | Lender pack; MYOB/Xero sending needs their keys | M | no |
| M111 | CUST-INVOICE-1 | DONE | src/app/dashboard/invoices; src/app/dashboard/customers/[id]; src/app/dashboard/quote-builder |  | S | no |
| M112 | INV-COST-2 | PART | RUN-MS9 P1; src/lib/inventory/resolve-cost.ts | Order fixed; allowlisted files still read catalogue cost direct (RUN-MS11: 42) | M | no |
| M113 | INV-BLIND-COUNT | DONE | RUN-MS7 phase 2 |  | S | no |
| M114 | INV-SUBMITCOUNT | DONE | RUN-MS7 phase 1; src/lib/inventory/count.ts |  | S | no |
| M115 | INV-VELOCITY-1 | PART | src/lib/inventory/velocity.ts; src/components/dashboard/InventoryVelocityPanel.tsx | Built and reachable, but no test found for it | S | no |
| M116 | INV-UOM-1 | PART | RUN-MS11 P4-6; RUN-MS12 P5; src/lib/inventory/uom.ts | Aria orders in single units; an order typed in cases is received as units; fractional stock parked | M | yes |
| M117 | INV-PAR-1 | DONE | RUN-MS9; src/lib/inventory/par-levels.ts |  | S | no |
| M118 | INV-CYCLE-1 | DONE | RUN-MS7 phase 3; src/lib/inventory/daily-tasks.ts |  | S | no |
| M119 | INV-STAFF-APP | DONE | src/app/inventory/[slug]/page.tsx; src/lib/inventory/scan-engine.ts; public/inventory-sw.js |  | S | no |
| M120 | INV-EXCEPTIONS | DONE | src/lib/inventory/exception-agent.ts; api/inventory/app/[slug]/review |  | S | no |
| M121 | INV-REPORTS | DONE | src/lib/inventory/reports.ts; report-pdf.ts; cron/send-scheduled-reports; InventoryReportsPanel |  | S | no |
| M122 | INVOICE-OCR-1 | DONE (batch seven, RUN-MS-TODAY) | RUN-GAPS-1 11; src/lib/inventory/bill-checks.ts; api/aria/receipt-scan/confirm saves stock and cost | Bill lines are not kept as supplier invoice lines; model bench not run | M | yes |
| M123 | INV-RECIPE-1 | PART | src/lib/pos/create-sale.ts:765 deducts for food venues | Whole-number stock only; units (g, ml) not converted; most items lack recipes | M | yes |
| M124 | FOODCOST-1 | PART | src/lib/inventory/avt.ts through src/lib/inventory/reports.ts | Built and reachable, but no test found for it | S | no |
| M125 | INV-WASTE-1 | PART | src/lib/inventory/waste.ts; src/app/pos/waste; staff app waste | Built and reachable, but no test found for it | S | no |
| M126 | INV-FORECAST-1 | DONE | RUN-MS10; src/lib/inventory/replenishment-agent.ts |  | S | no |
| M127 | INV-CONSOLIDATE-1 | PART | src/lib/inventory/stocktake.ts is the shared engine | Screens still separate: /pos/stocktake, new stocktake, dashboard, staff app | M | no |
| M128 | INV-AGENT-1 | DONE | src/lib/inventory/owner-agent.ts; src/lib/aria/ask/strategies/inventory-agent.ts |  | S | no |
| M129 | EXC-ANOM-1 | PART | RUN-SCAM-1; src/lib/pos/till-fraud-watch.ts | Discount patterns are not watched; refunds and voids are | S | no |
| M130 | SHRINK-1 | PART | src/app/pos/reports/cashier; src/lib/pos/drawer-detective.ts (RUN-POS-2 6) | Cashier report counts voids and no-sales; nothing flags unusual trends over weeks | S | no |
| M132 | I2-GOAL-AWARE | DONE | src/lib/aria/goal-context.ts, used by Ask and briefing |  | S | no |
| M133 | I3-PATTERN-MEMORY | DONE | src/lib/aria/pattern-detection.test.ts; RUN-MS-AGENTS.md | Tested; runs on Mondays, not nightly; clock, part months and wording fixed | S | no |
| M134 | I4-OUTCOME-LOOP | DONE | src/lib/aria/hypothesis/outcome-learning.ts; api/aria/outcomes; RUN-FEEDBACK-LEARN-1 |  | S | no |
| M135 | I5-I12 | DROPPED | Superseded by RUN-BRAIN-1-3, RUN-BRAIN-QUALITY-3, RUN-MIND-1 |  |  | no |
| M136 | GROUNDED-MIGRATION | PART | src/lib/ai/direct-anthropic-callers.test.ts stops growth | 166 non-test files still create Anthropic directly | L | no |
| M137 | BRAIN-BACKLOG-1 | DONE | RUN-MS-AGENTS.md has a closing line for each | Closed. Left open by choice: 38 places still write the AI log without reading the error (a test stops more) | S | no |
| M138 | BRAIN-BACKLOG-2 | DONE | RUN-MS-AGENTS.md has a closing line for each | Closed | S | no |
| M139 | ASK-SQL-1 | PART | query_business_data in src/lib/aria-tools.ts (fixed queries) | Free questions over own sales; ddl-pack 12 read-only role not in code | M | yes |
| M140 | FCST-1 | PART | src/lib/staff/sales-plan.ts, team bar 1 green | Sales per day only; no item forecast; no measured accuracy | M | no |
| M141 | AGENT-CROSS-1 | DONE | RUN-GAPS-1 9-10; RUN-PARITY-12; src/app/dashboard/approvals |  | S | no |
| M142 | ROUTINE-LEARN-1 | DONE | src/lib/aria/ask/repeated-routine.ts (from Ask use; Canopy telemetry is the other chat) |  | S | no |
| M143 | DEMAND-GEN-1 | PART | RUN-INBOX-1; cron/aeo-weekly; cron/loyalty-winback; RUN-VOICE-1 | Missed-call rescue; founder: phone provider and consent | M | no |
| M144 | EVAL-LAB-1 | PART | src/lib/aria/evals/ask (508 cases); eval:from-feedback | Shadow mode: new model beside the live one on real questions | M | no |
| M145 | ARIA-GATE-1 | DONE | src/lib/aria/ask/action-executor.ts; RUN-PARITY-12; RUN-PARITY-10 |  | S | no |
| M146 | ARIA-INVARIANT-1 | PART | canon-rail-guard and cron/inertness-scan do part | Live checks on data (one owner per number) with one registry | M | no |
| M147 | TS-DEFECT-1 | DONE | RUN-FIX-MONEY-1 P7 |  | S | no |
| M148 | TS-1-REST | DONE | src/components/customers/CustomerLabels.tsx; api/customers/[id]/labels; RUN-MS-AGENTS.md | Labels with an end date on a customer | S | no |
| M149 | TS-2 | DONE | src/app/staff/portal/chat; src/app/dashboard/staff/messages; RUN-TEAM-2 |  | S | no |
| M150 | TS-3 | PART | src/app/staff/portal/checkins; src/lib/staff/person-hr.ts | Work anniversaries, thanks between staff, go-first nudge | S | no |
| M150b | WHATSAPP-BSP | GATED | grep: no WABA or embedded signup | Founder: WhatsApp provider account and Meta verification | L | yes |
| M151 | TS-TRANSLATE | DONE | RUN-TEAM-2 (tap to translate, 20 languages); src/lib/staff/chat-languages.ts |  | S | no |
| M152 | TEAM-SEC-1 | DONE | src/lib/staff/timesheet-remove.ts; src/lib/staff/timesheet-edits.ts |  | S | no |
| M153 | TEAM-TRUTH-1 | DONE | RUN-FIX-MONEY-1; RUN-FIX-ROSTER-TZ; src/lib/staff/rates-on-file.ts |  | S | no |
| M154 | TEAM-DRIFT-1 | PART | supabase/migrations has the December team files | Older team table rules were not found as migrations; no run log closes it | S | no |
| M155 | TEAM-LINK-1 | DROPPED | Superseded by one roster: RUN-ROSTER-ONE; src/lib/staff/rostered.ts (shiftForClockIn) |  |  | no |
| M156 | TEAM-RULES-1 | DONE | src/lib/staff/timesheet-edits.ts; src/lib/staff/payroll-periods.ts; team bars 25-27 green |  | S | no |
| M157 | TEAM-EXCEPT-1 | DONE | src/lib/staff/timesheet-exceptions.ts; components/staff/NeedsYou.tsx; team bar 21 green |  | S | no |
| M158 | TEAM-CONSOLIDATE-1 | DONE | RUN-ROSTER-ONE; RUN-TEAM-5C |  | S | no |
| M159 | TEAM-COST-1 | DONE | team bar 2 green; src/app/owner/[slug]/page.tsx (labour %) |  | S | no |
| M160 | PAY-COST-RAIL-1 | DONE | src/lib/staff/award-pay.ts; src/lib/staff/pay-rates.ts; RUN-FIX-MONEY-1 |  | S | no |
| M161 | PAYROLL-1 | DONE | src/lib/staff/payroll.ts; team bars 27-29 green; RUN-FINISH-1 |  | S | no |
| M162 | LEAVE-1 | DONE | src/lib/staff/leave-accrual.ts; team bars 8 and 28 green |  | S | no |
| M163 | LABOUR-1 | DONE | src/lib/staff/auto-roster.ts; team bar 11 green |  | S | no |
| M164 | LABOUR-2 | DONE | src/lib/staff/scheduler.ts (our own rules, no OR-Tools); team bar 11 green |  | S | no |
| M165 | AWARD-1 | PART | src/lib/staff/award-rules.ts, award-rates.ts; team bar 24 red | Not yet compared with Fair Work's own pay calculator | M | no |
| M166 | TIME-1 | DONE | src/lib/staff/clock-punch.ts; break-plan.ts; team bars 17 and 20-22 green |  | S | no |
| M167 | STP-1 | GATED | RUN-TEAM-3; api/staff/payroll/[id]/lodge | Founder: STP_LODGE_URL and STP_LODGE_KEY from a registered sender; official codes missing | M | no |
| M168 | TIP-1 | GATED | RUN-POS-2 item 4; src/components/staff/EarlyPayPanel.tsx (share by hours) | Founder: how tips are shared. Tips by person served are reported | M | no |
| M169 | HIRE-1 | PART | RUN-TEAM-3 item 7; src/lib/staff/hiring.ts | No look-back on hires after the trial; hiring itself works | S | no |
| M169b | TEAM-SURFACE-114 | PART | docs/aria/TEAM-SCOREBOARD.md 28 of 30; PORTAL-SCOREBOARD 19 of 20 | Family business: owner as staff, unpaid family hours, several owners | M | yes |
| M170 | CANOPY-SHIFT-1 | OTHER-CHAT | phase J |  |  |  |
| M171 | SHELL-SECURITY-1 | OTHER-CHAT | phase J |  |  |  |
| M172 | STORE-1 | OTHER-CHAT | phase J |  |  |  |
| M173 | STORE-2 | OTHER-CHAT | phase J |  |  |  |
| M174 | KDS-1 | OTHER-CHAT | phase J (web kitchen screens already in src/app/pos/kds) |  |  |  |
| M175 | KDS-2 | OTHER-CHAT | phase J (courses hold and fire: RUN-POS-2 item 1) |  |  |  |
| M176 | TABLE-1 | OTHER-CHAT | phase J (tables, tabs, split bills: RUN-POS-2 item 1) |  |  |  |
| M177 | MENU-1 | OTHER-CHAT | phase J |  |  |  |
| M178 | AGG-1 | OTHER-CHAT | phase J |  |  |  |
| M179 | AGG-2 | OTHER-CHAT | phase J |  |  |  |
| M180-2 | EOD-1 | OTHER-CHAT | phase J (close and count: src/lib/pos/till-money.ts) |  |  |  |
| M181 | LOGBOOK-1 | OTHER-CHAT | phase J |  |  |  |
| M182 | DEVICE-1 | OTHER-CHAT | phase J |  |  |  |
| M183 | MULTI-SCREEN-1 | OTHER-CHAT | phase J |  |  |  |
| M184 | DISPLAY-2 | OTHER-CHAT | phase J |  |  |  |
| M185 | CANOPY-LITE | OTHER-CHAT | phase J |  |  |  |
| M186 | PH-5 | PART | src/lib/owner-app/offline-queue.ts; src/lib/owner-app/owner-route.ts | Built and reachable, but no test found for it | S | no |
| M187 | PH-MONEY | NONE | src/components/owner-app/BottomNav.tsx has Today, Decisions, Jobs, Aria | Money tab: bank balance, takings, bills due, spendable | M | no |
| M188 | PH-APPROVALS | PART | src/app/owner/[slug]/decisions; src/components/owner-app/PushOptIn.tsx | One-tap signed link by SMS or email, without opening the app | M | no |
| M189 | LL-IOS | GATED | grep: no Capacitor or iOS project | Founder: Apple developer account | L | no |
| M190 | MM-ANDROID | GATED | grep: no Android wrapper | Founder: Google Play account | M | no |
| M191 | NN-PUSH | DONE | src/lib/push/notifyOwner.ts; public/owner-sw.js; staff-sw.js; community-sw.js |  | S | no |
| M192 | OO-OFFLINE | DONE | public/owner-offline.html; public/owner-sw.js; src/lib/owner-app/pwa.ts |  | S | no |
| M193 | CX-UI-POLISH | PART | RUN-CX-APP-2; RUN-EXTERNAL-LINKS; RUN-PHONE-PASS | Customer app done; community and loyalty pages not restyled in one pass | M | no |
| M194 | CX-D2 | PART | src/lib/community/shop-pulse.ts; RUN-MS-AGENTS.md | Busy or quiet line built, off until switched on. "Who is here now" left out: nobody has said they are there | M | no |
| M195 | CX-D3 | DONE | src/lib/community/cold-start-cards.test.ts; RUN-MS-AGENTS.md | Tested; no longer says how many sales a shop made | S | no |
| M196 | CX-GAME | DONE | src/lib/community/game.test.ts; RUN-MS-AGENTS.md | Tested; a failed read or an empty week no longer gives rewards | S | no |
| M197 | BOOK-TABLE-RESTORE | DONE | src/components/booking/BookingFlow.tsx (area and table modes) |  | S | no |
| M198 | BOOK-DEPOSITS | PART | src/lib/bookings/no-show.ts records no-shows | Deposits when booking; no-show score per guest | M | yes |
| M199 | BOOK-WAITLIST | NONE | grep: no waitlist file in src | Join a list; text the next guest when a table frees | M | yes |
| M200 | BOOK-UPSELL | PART | RUN-STEAL-1 phase 3; src/lib/booking/booking-extra.ts | Reserve with Google; needs Google partner approval | M | no |
| M201 | ORD-3D | DONE | RUN-CX-APP-2; src/components/cx/LiveCup.tsx, LiveFood.tsx |  | S | no |
| M202 | REELS-R2-R5 | PART | src/components/reels/TimelineEditor.tsx; api/reels/ai-edit, captions, render | No run log or test proves the full editor; end-to-end check missing | M | no |
| M180 | REELS-R6a | PART | src/app/dashboard/social; components/dashboard/social/ContentCalendar.tsx | Posts go out once a day (dispatch/h09), not at the chosen time; no YouTube | M | no |
| M180b | REELS-R6b | PART | src/app/api/social/analytics/route.ts | Sales per post from the till | M | no |
| M180c | REELS-R7a | PART | src/app/api/social/approve/route.ts; posts/bulk-approve | Owner approves; staff have no way to draft a post | S | no |
| M180d | REELS-R7b | PART | src/app/api/aria/social-suggest/route.ts uses slow day and roster | Post drafts by themselves on spike, low stock or new tier | M | no |
| M180e | REELS-R8 | PART | src/app/api/aria/social-suggest/route.ts; api/social/growth-post | Captions are page suggestions; not tied to a product's till sales each time | S | no |
| M180f | REELS-SCENE-KIT | PART | src/lib/artifacts/motion/reel-video.ts makes MP4 from one template | Eight to ten scenes filled from the till | M | no |
| M204 | REELS-R9-R11 | NONE | grep: no sales-spike trigger for posts | Spike trigger, call-to-action from the till, narrator | M | no |
| M204b | REELS-FACESWAP | GATED | grep: only an editor mention | Founder: yes or drop (consent and rights risk); then a face-swap key | M | yes |
| M205 | STUDIO-GEN-A | DONE | RUN-BRAIN-8; RUN-FREE-DESIGN-1; RUN-DESIGN-ROUTER-1 |  | S | no |
| M206 | STUDIO-GEN-B | DONE | RUN-PARITY-7-8 and RUN-SIM-1 (mini-apps in a sealed frame) |  | S | no |
| M207 | LOOKS-1 | PART | src/lib/pos/remove-background.ts in ProductForm; dashboard/studio | Phone snap to finished product photo in one step; remover needs RAPIDAPI_KEY | M | no |
| M208 | PUBLIC-PAGES-1 | PART | src/app/[slug], menu/[slug], store/[slug], book/[slug] from live data | A real home page for the shop; own domain | M | yes |
| M209 | SEO-2-3-4 | PART | src/app/dashboard/seo; src/lib/seo; crons seo-crawl, seo-keyword-check, seo-verify-fixes | Built, but no test covers it | S | no |
| M210 | PAY-RAIL-DECISION | GATED | no code | Founder: Stripe Connect, partner bank or own licence | S | no |
| M211 | PAY-RAIL-1 | GATED | no code | Founder: M210 first | L | yes |
| M212 | CAPITAL-1 | GATED | src/app/dashboard/financing | Founder: funding partner | L | yes |
| M213 | BENCH-1 | PART | src/app/dashboard/compare (tax office ranges, RUN-FEAT-186) | Comparison with other Aria shops; needs 30 or more customers | M | yes |
| M214 | WHATIF-1 | DONE (batch seven, RUN-MS-TODAY) | RUN-SIM-1 | No price elasticity from the shop's own history in the tool | M | no |
| M215 | OUTCOME-TRACK-1 | DONE | src/lib/aria/hypothesis/outcome-learning.ts; /saved (RUN-OTHER-AI-45 P1); cron/outcome-check |  | S | no |
| M216 | SUPPLIER-AGENT-1 | PART | src/lib/agents/supplier-negotiation-agent.ts; dashboard/agents; RUN-FINISH-1 outcomes | Built, but no test covers the agent; contract prices have no entry screen | S | no |
| M217 | STAFF-AGENT-1 | PART | src/app/staff/portal/ask; src/lib/staff/ask-me.ts | Answers only own shifts and pay; no "how do we do this" from recipes and handbook | M | no |
| M218 | CUSTOMER-AGENT-1 | DONE | src/app/dashboard/website-chat; src/app/api/public/widget/chat/route.ts; RUN-INBOX-1 |  | S | no |
| M219 | COMPLIANCE-PACKS | PART | src/lib/bas; src/app/dashboard/bas (Australia only) | Tax rules are code, not country packs; no NZ or UK | L | yes |
| M220 | ACCT-1 | GATED | src/app/api/pos/xero-sync; src/app/dashboard/xero | Founder: XERO_CLIENT_ID and XERO_CLIENT_SECRET | S | no |
| M221 | ACCT-2 | GATED | src/lib/connectors/providers.ts (reads MYOB invoices) | Founder: MYOB_CLIENT_ID and SECRET. Daily journal to MYOB also unbuilt | M | no |
| M222 | AGE-1 | PART | RUN-POS-1 10: ID asked before 18+ items on the till | Scanning a licence; age check on online orders; refused-sale log | M | yes |
| M223 | RSA-1 | DONE | src/lib/staff/doc-types.ts; src/lib/staff/attention.ts (expiry); staff/portal/documents |  | S | no |
| M224 | HOURS-1 | NONE | grep: no licensed-hours rule | Till stops or warns on alcohol outside licence hours | S | no |
| M225 | MARKETPLACE-1 | NONE | src/app/dashboard/marketplace is second-hand listings | "In stock near me" search across shops | L | yes |
| M226 | GLOBAL-1 | NONE | grep: no NZ support in src | NZ tax, holidays, wages, phone formats | L | yes |
| M227 | API-1 | PART | src/app/api/public/mcp/route.ts (keys, read and propose) | General REST API, webhooks out, OAuth, sandbox | L | yes |
| M228 | FRANCHISE-1 | PART | src/app/dashboard/locations; api/settings/locations (parent_account_id) | Shared menu and price control; royalty sums | L | yes |
| M229 | EDI-1 | GATED | grep: Metcash/ALM ordering absent | Founder: EDI provider and wholesaler accounts | L | yes |
| M230 | ESL-1 | GATED | src/lib/integrations/directory.ts lists it only | Founder: shelf-label vendor and hardware | M | no |
| M231 | MARKET-1 | NONE | no code; waits for M227 | App marketplace for outside developers | L | yes |
| M232 | WW-PERF | DONE | RUN-SPEED-1; RUN-M23; RUN-ASK-LATENCY-1 |  | M | no |
| M233 | AVATAR-3 | PART | RUN-MS16C (avatar in Ask panel) | Mouth shapes, clear background and orb fallback not confirmed together | M | no |
| M234 | PHASE-AN | PART | RUN-MICRO-10; RUN-FEEL-1 | Ten of the 22 built as named; rest not found | M | no |
| M235 | FREE-AI-7 | PART | lib/ai/nano.ts; lib/moderation/nsfw-check.ts; lib/pos/receipt-ocr.ts; pgvector memory (RUN-GAPS-1) | Whisper not used; forecast is weekday average only | M | no |

## Phases O to U, steals, spine

| id | name | verdict | proof | missing | size | db change |
|---|---|---|---|---|---|---|
| M236 | BE-1 model gateway | PART | src/lib/ai/direct-anthropic-callers.test.ts | Up to 169 routes still call Anthropic directly instead of the gateway | L | no |
| M237 | BE-2 prompt cache ordering | DONE | src/lib/aria/providers/anthropic.ts | - | - | no |
| M238 | BE-3 engine registry | DROPPED | docs/aria/RUN-BRAIN-1-3.md | Superseded by the business snapshot and fact ledger, over the existing velocity and cost engines | - | no |
| M239 | BE-4 intelligence repositories | DROPPED | src/lib/aria/snapshot/business-snapshot.ts | Superseded by the one snapshot reader | - | no |
| M240 | BE-5 intent router | DROPPED | docs/aria/RUN-MIND-1.md | Superseded by one model answering, with code fast paths kept | - | no |
| M241 | BE-6 ai_jobs batch table | DROPPED | src/app/api/cron/standing-jobs-scan/route.ts | Superseded by background jobs and the batch submit and poll crons | - | no |
| M242 | BE-7 semantic answer cache | NONE | src/lib/aria/cached-answer.ts | Only an outage fallback matched on words; no cache by meaning | M | yes |
| M243 | BE-8 audit tables | DONE | src/lib/aria/evidence/ledger.ts | - | - | no |
| M244 | BE-9 cost controls | DONE | docs/aria/RUN-MIND-1.md | - | - | no |
| M244b | BE-9b DeepSeek lane | GATED | src/lib/aria/providers/openrouter.ts | KEY: OpenRouter account key. Provider code and test exist | S | no |
| M245 | BE-10 harness, verifier, eval set | DONE | docs/aria/RUN-BRAIN-2B.md | - | - | no |
| M246 | GEM-1 Gemini in the gateway | DONE | src/lib/aria/providers/gemini.ts | Works only while the Gemini account has credit | - | no |
| M247 | GEM-2 page context rail | DONE | docs/aria/RUN-GAPS-1.md | - | - | no |
| M248 | GEM-3 budget and precompute rail | PART | src/lib/aria/daily-limit.ts | Daily limit exists; precomputed fallback when the limit is reached was not found | S | no |
| M249 | GEM-4 agent rail | DONE | src/lib/aria/agents/composer.ts | - | - | no |
| M250 | GEM-5 media rail | PART | src/app/api/studio/generate-video/route.ts | Studio, reels and social make media separately; no single shared path | M | no |
| M251 | GEM-6 render rail | DONE | docs/aria/RUN-FREE-DESIGN-1.md | - | - | no |
| M252 | GEM-F1 morning brief | DONE | src/app/dashboard/daily-briefing/page.tsx | - | - | no |
| M253 | GEM-F3 watchers | DONE | docs/aria/RUN-OTHER-AI-45.md | - | - | no |
| M254 | GEM-F4 hypothesis tournament | NONE | src/lib/aria/hypothesis/generate.ts | Ideas are generated and tracked; none compete against each other | M | no |
| M255 | GEM-F5 generative reports | DONE | docs/aria/RUN-BRAIN-8.md | - | - | no |
| M256 | GEM-F6 mini-apps | DONE | docs/aria/RUN-SIM-1.md | - | - | no |
| M257 | GEM-F7 exception inbox | DONE | src/app/dashboard/approvals/page.tsx | - | - | no |
| M258 | GEM-F8 voice | GATED | docs/aria/RUN-VOICE-1.md | KEY: Deepgram, Azure Speech or a valid ElevenLabs key | S | no |
| M259 | GEM-F9 media studio | PART | src/app/dashboard/reels/page.tsx | Pages and routes exist; no proven end-to-end run or tests beyond address safety | M | no |
| M260 | GEM-F10 image studio | PART | src/app/dashboard/studio/page.tsx | Page exists; no run log or behaviour tests prove making and saving an image | S | no |
| M261 | GEM-F11 customer-facing AI | DONE | src/lib/aria/public-chat-guard.ts | - | - | no |
| M262 | GEM-F12 community remix | GATED | docs/aria/RUN-PARITY-FEAT-1.md | DECISION: may venues share templates with each other | M | yes |
| M263 | GEM-F13 connectors | GATED | src/lib/connectors/directory.ts | KEY: Google, Microsoft, Xero and MYOB client credentials | S | no |
| M264 | GEM-F14 WebMCP | NONE | src/app/api/public/mcp/route.ts | Server connector exists; no browser page registers tools | M | no |
| M265 | REPORTS-CORE | PART | src/app/pos/reports/page.tsx | Till, team, weekly and scheduled reports use separate models and filters; no shared catalogue | L | no |
| M266 | REPORTS-SCHEDULER | DONE | src/app/dashboard/settings/reports/page.tsx | Needs the Resend key live; delivery in production not checked | - | no |
| M267 | REPORTS-CHANNELS | PART | src/lib/reports/send-scheduled-reports.ts | Scheduled reports go by email only; no phone, SMS or WhatsApp, no delivery log screen | M | no |
| M268 | REPORTS-ARIA-EMIT | PART | src/app/api/canopy/reports/route.ts | Ask makes documents and schedules, but not entries in one shared report library | S | no |
| M269 | REPORTS-CROSS | PART | src/lib/inventory/reports.ts | Stock report library exists; no report joins stock, sales, staff and loyalty | M | no |
| M270 | OWNER-LIFE-1 My Life | NONE | src/app/dashboard/cash-flow/verdict.ts | Business cash view only; no personal money, runway to spendable, or owner dashboard | L | yes |
| M271 | OWNER-LIFE-2 price watchlists | NONE | src/lib/aria/watchers/create.ts | Watchers read stock and sales only; no outside prices for personal plans | M | yes |
| M272 | OWNER-LIFE-3 trip planning | NONE | src/lib/aria/slow-day.ts | Quiet days are known; no trip planner joining money, cover and dates | M | no |
| M273 | OWNER-LIFE-5 schedule first | NONE | src/app/dashboard/staff/roster/page.tsx | No owner personal schedule joined to roster and bookings | M | yes |
| M274 | OWNER-LIFE-6 trade-off cards | NONE | src/lib/aria/compute/card-cost.ts | Needs M273 first; no dollar-priced time conflicts | S | no |
| M275 | OL-7 pay yourself first | NONE | src/app/dashboard/cash-flow/verdict.ts | No owner pay target, set-aside or tracking | M | yes |
| M276 | OL-8 sick-day pack | NONE | src/lib/staff/roster-cover.ts | Staff sick cover exists; nothing hands the shop over when the owner is sick | M | no |
| M277 | OL-9 licence wall | PART | src/app/dashboard/compliance/page.tsx | Staff certificates tracked; owner and venue licences are a checklist without a business-closing warning | S | no |
| M278 | OL-10 life projects | NONE | src/lib/aria/goals/goals.ts | Business goals only; no personal and business ledger split | M | yes |
| M279 | OL-11 burnout ledger | NONE | src/app/staff/portal/checkins/page.tsx | Staff check-ins only; nothing tracks the owner's own hours or load | S | yes |
| M280 | OL-12 exit horizon | NONE | src/app/dashboard/finance/page.tsx | No sale-readiness or value view | M | no |
| M281 | OL-BRIEF one merged brief | PART | src/components/aria/DailyMinute.tsx | Business brief done; personal half waits for M270 and M273 | S | no |
| M282 | M-1 stock confidence | NONE | src/lib/products/availability.ts | Customer pages show in or out, never quantity with time last checked | S | no |
| M283 | M-2 GTIN catalogue | NONE | src/app/api/pos/import/map-columns/route.ts | Barcodes import per shop; no matching of products across shops | L | yes |
| M284 | M-3 postcode search | NONE | src/app/api/community/marketplace/route.ts | Community listings search only; no live stock search by postcode | L | yes |
| M285 | M-4 reserve and collect | PART | src/app/api/public/store | Online pickup ordering exists; no hold without paying and no attribution receipt | M | yes |
| M286 | M-5 attribution billing | NONE | src/lib/billing/plans.ts | No new-customer proof and no per-customer charge | M | yes |
| M287 | M-6 loyalty network | NONE | src/lib/loyalty.ts | Loyalty stays inside each business | L | yes |
| M288 | M-7 density playbook | GATED | src/app/community/discover/page.tsx | DECISION: which postcode and shops to sign first; founder field work | S | no |
| M289 | GESTURE-RESEARCH | NONE | src/components/aria/AriaTalkingHead.tsx | No research paper; "gesture" in code means avatar moves | S | no |
| M290 | AIRDECK-2 | NONE | src/components/pos/till-next/floor-scene.ts | No camera hand tracking anywhere in the web app | L | no |
| M291 | GESTURE-SURFACES | NONE | src/lib/voice/hands-busy.ts | Hands-busy voice mode only; no camera gestures | L | no |
| M292 | DESIGN-REMOTE-EXEC | OTHER-CHAT | canopy/src/main/index.ts | Phase T | - | - |
| M293 | DESIGN-OFFLINE-SCOPE | OTHER-CHAT | canopy/src/main/index.ts | Phase T | - | - |
| M294 | DESIGN-BROKER-CONTRADICTION | OTHER-CHAT | canopy/src/main/index.ts | Phase T | - | - |
| M295 | DESIGN-EMPTY-BUSINESS | OTHER-CHAT | canopy/src/main/index.ts | Phase T | - | - |
| M296 | DESIGN-COST-GOVERNANCE | OTHER-CHAT | canopy/src/main/index.ts | Phase T | - | - |
| M297 | DESIGN-UPDATE-SAFETY | OTHER-CHAT | canopy/src/main/index.ts | Phase T | - | - |
| M298 | DESIGN-EXPORT | OTHER-CHAT | src/lib/aria/export/data-export.ts | Phase T; note Aria's own full export is already built | - | - |
| M299 | CONNECTOR-BROKER-1 | OTHER-CHAT | src/lib/connectors/broker.ts | Phase T; note Aria already has a broker to reuse | - | - |
| M300 | TOOL-SEARCH-1 | OTHER-CHAT | src/lib/connectors/ask-tools.ts | Phase T | - | - |
| M301 | ARIA-BROWSER | OTHER-CHAT | canopy/src/main/windows.ts | Phase T | - | - |
| M302 | NZ-PACK | NONE | src/lib/bas/sales-totals.ts | Australian tax, awards and holidays only; no country setting | L | yes |
| M303 | UK-PACK | NONE | src/lib/bas/sales-totals.ts | Waits for a country setting; no MTD VAT | L | yes |
| M304 | IE-PACK | NONE | src/lib/bas/sales-totals.ts | Waits for a country setting | L | yes |
| S5-2 | PAYLOAD-EXACT-APPROVAL | PART | src/lib/aria/action-approval.ts | Email and SMS send exact wording; other approved actions have no payload fingerprint or re-queue | S | yes |
| S1-2 | HOUSE-RULES-LEARN | PART | src/components/owner-app/proactive/RulesPanel.tsx | Rules learned, edited, expired, times used shown; originating chat not shown | S | no |
| S2-2 | SKILLS-FROM-WHAT-THEY-HAVE | PART | src/lib/aria/skills/taught.ts | Taught from chat; not from pasted checklist or photo, and not shared as staff checklist | M | no |
| S3-2 | DATA-FIRST-INTERVIEW | PART | src/lib/aria/onboarding-house-rules.ts | Onboarding asks and saves rules; it does not draft them from till data first | M | no |
| S4-2 | CONNECTOR-HONESTY | PART | src/lib/connectors/directory.ts | Honest not-connected states; no dollar ceiling, time window or source label on cards | M | yes |
| S7-2 | CAPABILITY-SENTENCE | DONE | src/components/owner-app/proactive/RulesPanel.tsx | - | - | no |
| S8a | WHAT-ARIA-KNOWS | PART | src/app/dashboard/aria/memory/page.tsx | List with source and forget; no map, ledger check, or correction that becomes a rule | M | no |
| S8b | THE FLOOR | PART | src/components/venue/VenueView3D.tsx | 3D tables with live bills; no stock shelves, clocked-in staff, problem spot or time replay | L | no |
| S8c | ENGINES-DISAGREE | PART | src/lib/aria/council-conflicts.ts | Conflicts found inside deep answers only; owner cannot see two engines disagree and resolve | S | no |
| AR-1 | AGENT-REACH-DEV | DROPPED | docs/aria/ARIA-MEGA-SPRINT-INDEX.md | Not product work: a founder tool on his own machine | - | no |
| AR-2 | REELS-SOURCING | NONE | src/app/api/reels/ideas/route.ts | Ideas use till data; nothing reads what performs on social | M | no |
| AR-3 | FEED-COLD-START | NONE | src/app/api/community/feed/route.ts | No seed content for a new community feed | S | no |
| AR-4 | MENTION-MONITOR | PART | src/app/api/aria/social-listening/route.ts | Route exists but no screen or schedule calls it | M | no |
| G1 | KILL-MODE-PICKER | DONE | docs/aria/RUN-MIND-1.md | One optional "Think it through" switch remains by design | - | no |
| G2 | MEMORY-ALL-LANES | DONE | src/lib/aria/ask/strategies/main.ts | - | - | no |
| G3 | WHO'S-HANDLING-WHAT | PART | src/app/pos/agents/activity/page.tsx | Job strip and agent activity exist separately; no single feed with hand-offs and waits | S | no |
| G4 | TRUST-LADDER | GATED | docs/aria/OTHER-AI-45.md | DECISION: what may ever run by itself after repeated clean approvals | M | yes |
| G5 | WATCH-YOUR-SHIFT | PART | src/lib/aria/ask/repeated-routine.ts | Spots repeated questions; not routines from till, clock-in and stock events | M | no |
| G6 | FLOOR-CAPTURE | GATED | src/lib/voice/hands-busy.ts | DECISION: staff consent and privacy review for spoken capture | M | yes |
| G7 | LIVING-ARTIFACT | DONE | docs/aria/RUN-FREE-DESIGN-1.md | - | - | no |
| G8 | SOURCE-READS | DROPPED | docs/aria/DURABLE-ENGINE-DECISION.md | Research reading, no product outcome; durable-engine choice made without it | - | no |
| G9 | SUPPLIER-PORTAL-NO-API | GATED | src/lib/browser-helper/runner.ts | KEY: Browserbase or Steel account key, and the owner's switch | S | no |
| P0 | ONE-REAL-VENUE | GATED | docs/aria/ARIA-MEGA-SPRINT-INDEX.md | DECISION: which venue runs one real day | S | no |
| P1 | KILL-FAKE-COSTS | DONE | docs/aria/RUN-SUBSTRATE-1.md | Reads treat them as unknown; owners must still enter real costs | - | no |
| P2 | DECREMENT-REMEASURE | PART | docs/aria/RUN-POS-INTEGRITY-1.md | Stock recording fixed later; no re-measure over real, unseeded sales recorded | S | no |
| V1 | CRED-SURROGATION | PART | src/lib/connectors/vault.ts | Tokens stay server-side in the vault; no swap at the sandbox network edge | M | no |
| V2 | CHEAP-TAINT | NONE | src/lib/aria/customer-pii.ts | No run is marked after reading customer details; outbound calls not restricted by it | M | no |
| V3 | SCOPED-APPROVALS | DONE | src/lib/aria/proactive/policy.ts | - | - | no |
| V4 | SINGLE-USE-CARD | GATED | src/lib/security/pay-safe.ts | DECISION: may Aria ever pay, and with which card issuer | L | yes |
| V5 | SANDBOX-JOBS | GATED | src/lib/sandbox/runner.ts | DECISION: switch on ARIA_SANDBOX in Vercel; metered cost | S | no |
| V6 | ARIA-INBOX supplier bills by email | PART | src/app/api/webhooks/inbox-email/route.ts | Email inbox keeps attachment names only; bills must be photographed, not read from email | M | no |
| V7 | MISSED-CALL-RESCUE | GATED | docs/aria/OTHER-AI-45.md | DECISION: phone provider and caller consent wording | M | no |
| V8 | VOICE-TOOLS-FIRST | PART | src/lib/voice/telephony/phone-brain.ts | Phone answers questions; it cannot check a table and book with confirmation | M | no |
| V9 | AGENT-ENDPOINT | GATED | src/app/api/public/mcp/route.ts | DECISION: what may be public. Owner-token version is built | S | no |
| V10 | BUSINESS-PASSPORT | NONE | src/app/dashboard/financing/page.tsx | No signed two-year pack for a lender or buyer | M | no |
| V11 | DOC-CHAT | DONE | src/lib/aria/documents/long-doc-processor.ts | - | - | no |
| V12 | INTERRUPTION-BUDGET | PART | src/lib/aria/proactive/channels.ts | Quiet hours and grouping exist; no fixed daily allowance or evidence bar | S | no |
| V13 | WAKE-RUNTIME | PART | src/app/api/cron/standing-jobs-scan/route.ts | Clock and hourly checks work; nothing wakes on the event, and goals are not re-checked | M | yes |
| V14 | STANDING-GOALS | PART | src/lib/aria/goals/progress.ts | Three measured goals; no food-cost goal, weekly re-check or one-change-at-a-time | M | no |
| V15 | KEEP-YOUR-POS-INGEST | GATED | src/lib/integrations/square.ts | KEY: Square app credentials. Products, customers and sales sync is written and tested | S | no |
| V16 | OWN-WORLD-PREFILL | NONE | src/app/onboarding/details/page.tsx | Onboarding does not read the owner's website or Google listing | M | no |
| V17 | ROUTE-LIFE-OUT | GATED | docs/aria/ARIA-DECISIONS-MASTER.md | DECISION: does Aria hand personal tasks to other assistants | S | no |
| V18 | AGENT-FRONT-DOOR-SPEC | GATED | src/app/api/public/mcp/route.ts | DECISION: same as V9; no published description file exists | S | no |
| V19 | AGENT-CALLER-IDENTITY | PART | src/app/api/connectors/mcp-tokens/route.ts | Owner issues tokens; outside agents cannot register themselves with limits | M | yes |
| V20 | CONSEQUENCE-LEDGER | PART | src/lib/staff/roster-price-ledger.ts | Before and after kept for roster and plans; not for every approved action | M | yes |
| V21 | AGENT-PROBATION | GATED | docs/aria/OTHER-AI-45.md | DECISION: same as G4 | M | yes |
| V22 | SIM-BEFORE-REAL | PART | src/lib/aria/evals/ask | Fixture shops test answers; no replay of a real shop's day against agents | M | no |
| BRAIN-3 | "M19" row: one classifier | DROPPED | docs/aria/RUN-MIND-1.md | Superseded by one model answering every question | - | no |
| M19B | PULSE-SENTINEL-1 | NONE | docs/aria/runs/M19B-PULSE-SENTINEL-1.md | Halted at the start; revised brief never run | L | yes |
| SHARE-1 | Shared catalogue across own stores | GATED | src/app/api/settings/locations/route.ts | DECISION: does each added store pay its own subscription? Nothing is copied today | L | yes |
| CONNECT-1..5 | Aria Connect (and LENS-1/2) | PART | src/app/[slug]/page.tsx | Customer app, offers, community built; no one Connect home across shops | L | yes |
| M19C | MONEY-HOLES-1 | DONE | docs/aria/RUN-SUBSTRATE-1.md | First real scheduled report email in production not checked | - | no |
| M19D | Decision expiry | DONE | src/app/api/cron/decision-expiry-sweep/route.ts | - | - | no |
| M19E | Inventory re-measure | NONE | src/lib/inventory/older-totals.test.ts | Never written; same work as P2 | S | no |
| EVENT-RAIL | One event table and helper | GATED | src/app/api/cron/decision-expiry-sweep/route.ts | DECISION: how long to keep events | M | yes |
| CARD-GATE-1 | Shadow gate | GATED | docs/aria/ARIA-DECISIONS-MASTER.md | DECISION: the spec's three questions | M | yes |
| CARD-GATE-2 | Enforce gate | GATED | docs/aria/ARIA-DECISIONS-MASTER.md | DECISION: waits on CARD-GATE-1 | M | no |
| CARD-GATE-3 | Learn from gate | GATED | docs/aria/ARIA-DECISIONS-MASTER.md | DECISION: waits on CARD-GATE-1 | M | no |
| ARIA-ATTACH-CUSTOMER-1 | Join by QR on the customer display | GATED | docs/aria/ARIA-DECISIONS-MASTER.md | DECISION: preflight 1.4, how a scan ties to the open sale | M | yes |
| JEV-EVAL-1 | Jev against Haiku | GATED | docs/aria/ARIA-DECISIONS-MASTER.md | KEY: Jev API key | S | no |
| HOUSE-RULES-1 | House rules paste | DROPPED | src/lib/aria/proactive/rules-store.ts | Superseded by standing rules in PARITY-12; leftovers sit in S1-2 | - | no |
| GSI-CONSENT | Google sign-in shows ariaos.site | GATED | docs/aria/ARIA-DECISIONS-MASTER.md | ACCOUNT: Google consent screen and a custom sign-in domain | S | no |
| CO-0..CO-12 | Canopy OS modes (13 rows) | OTHER-CHAT | canopy/src/main/windows.ts | Built elsewhere | - | - |
| STORE-MANAGER | Canopy Store Manager agent | OTHER-CHAT | src/lib/manager/run-manager.ts | Canopy; Aria's manager run already exists | - | - |
| INV-STOCK-BASELINE | Stock baseline | PART | docs/aria/INV-BASELINE-PREFLIGHT.md | Counting works; no guided first-count baseline marking stock before it as untrusted | M | yes |
| STAFF-REMINDERS | Staff app shift reminders | DONE | src/app/api/cron/staff-notices/route.ts | - | - | no |
| INDUSTRY-SIDEBAR | Menu by kind of business | DONE | src/lib/industry-features.ts | - | - | no |
| MODEL-2 | Move off retiring models | DONE | docs/aria/RUN-SUBSTRATE-1.md | - | - | no |
| MOAT-1 | EARNED TRUST | GATED | docs/aria/OTHER-AI-45.md | DECISION: same as G4 | M | yes |
| MOAT-2 | MONEY FOUND | PART | src/lib/aria/skills/runners-ledger.ts | Before-and-after shown honestly; no untouched comparison group, so savings stay unknown | L | yes |
| MOAT-3 | THE FRONT DOOR | GATED | src/app/api/public/mcp/route.ts | DECISION: what outside assistants may see and do | M | no |
| MOAT-4 | INDEPENDENTS' NETWORK | GATED | src/app/api/cron/industry-benchmarks/route.ts | DECISION: pooling anonymous figures between customers | L | yes |
| C-D1 | Reliable answer path | GATED | src/lib/aria/providers/openai.ts | KEY: OpenAI backup key or Gemini credit; fallback and alerts built | S | no |
| C-D2 | One Money Found product | PART | src/lib/aria/skills/runners-ledger.ts | Same gap as MOAT-2 | L | yes |
| C-D3 | Benchmark from tax office ranges | DONE | src/app/dashboard/compare/page.tsx | - | - | no |
| C-D4 | Every proposal needs two lanes | GATED | src/lib/aria/signal-gate.ts | DECISION: waits on CARD-GATE; no code enforces two sources | M | no |
| C-D5 | Lead with right cost lever | PART | src/lib/aria/business-kind.ts | Aria knows the kind; no opening cost focus per kind | S | no |
| C-D6 | Front door | GATED | src/app/api/public/mcp/route.ts | DECISION: same as MOAT-3 | M | no |
| C-D7 | Rules plus cards expiring at real cutoff | PART | src/lib/decisions/createDecision.ts | Allow, ask, never done; expiry not tied to supplier cutoff | S | no |
| C-D8 | Voice order | GATED | src/lib/voice/telephony/phone-brain.ts | DECISION: same as V7 | M | no |
| C-D9 | Drop generic paid features | DROPPED | docs/aria/ARIA-COMPETITOR-AI-UPDATE-2026-12.md | A pricing position, not a build | - | no |
| C-D10 | Award: integrate, not build | DROPPED | docs/aria/RUN-TEAM-6.md | Superseded: awards were built in the TEAM sprints | - | no |
| C-D11 | Compliance adds | GATED | src/app/privacy/page.tsx | DECISION: legal wording on automated decisions; ClickSend sender registration | S | no |
| C-D12 | Pricing shape | GATED | src/lib/billing/plans.ts | DECISION: one flat price per venue, and the figure | S | no |
| C-D13 | Canopy night shift | OTHER-CHAT | canopy/src/main/index.ts | Canopy | - | - |
| C-E | THE CREW interface | GATED | src/lib/aria/agents/roles.ts | DECISION: one face or a visible crew. Named roles already run | M | no |
| C-G | OWNER-BUILT MODS (slices A, B, C) | OTHER-CHAT | src/lib/security/sealed-frame.ts | Canopy only by his ruling; mini-apps cover the Aria side | - | - |
| C-H | MAIN ARIA | PART | src/app/admin/system/page.tsx | Error and AI failure alerts exist; no per-shop health board, drafted fixes or founder gate | L | yes |
| M11P1 | WORKS-PAR-1 parallel lanes | PART | src/lib/aria/goals/goal-jobs.ts | Up to four listed jobs together; one message not split, no order between tasks | M | yes |
| M11P2 | WORKS-PAR-2 write claims | PART | src/app/dashboard/approvals/page.tsx | One approvals list exists; two jobs can change the same thing | M | yes |
| M11P3 | WORKS-PAR-3 owner view | PART | src/components/aria/GoalJobs.tsx | Per-job progress and stop; no stop-all | S | no |
| M11P4 | WORKS-PAR-4 checker and one report | NONE | src/lib/aria/works/report.ts | Each plan reports alone; no check pass or merged report | M | no |
| MB1 | PRICED-ROSTER | DONE | docs/aria/RUN-MB1.md | - | - | no |
| MB2 | INVOICE-VS-DOCK | DONE | src/lib/inventory/bill-checks.ts | - | - | no |
| MB3 | WALK-IN-BRIEF | PART | src/lib/aria/skills/runners-ledger.ts | Regulars, usual and gap done; no stock cover of their usual or who served them | S | no |
| MB4 | ASKED-TWICE | PART | src/lib/aria/ask/repeated-routine.ts | Offers a tool after three days; does not offer a standing check | S | no |
| MB5 | SHIFT-OPENER | DONE | src/lib/aria/opener/shift-opener.ts | Thirty-day use not measured | - | no |
| MB6 | MARGIN-HONEST-PROMOTE | PART | src/app/api/aria/promo-suggest/route.ts | Suggested promotions check known margin; other promotion drafts skip margin, stock cover and sold-out items | M | no |
| MB7 | VENUE-TRUTH-FEED | GATED | src/app/menu/[slug]/page.tsx | DECISION: what may be published for other assistants; basic page markup exists | S | no |
| MB8 | ONE-ANSWER-ENGINE | PART | src/lib/aria/public-chat-guard.ts | Price, stock and allergens answered by code; table availability is not one shared answer | M | no |
| MB9 | DAY-IN-60 | PART | src/lib/aria/episode/script.ts | Spoken daily minute done; no vertical video, tomorrow's risk or staff lessons | M | no |
| MB10 | PROPOSED-MINI-APPS | PART | src/lib/aria/ask/repeated-routine.ts | Offered from repeated questions; not from an anomaly, and earnings per tool not shown | M | no |
| MB11 | FEE-XRAY | PART | src/lib/aria/compute/card-cost.ts | Card cost estimated from published rates; no actual fees per payment type or settlement | M | yes |
| MB12 | AU-RULES-GUARD | PART | src/lib/staff/pay-extras.ts | Super due dates and award checks done; no casual-pattern flag or check on every proposal | M | no |
| MB13 | SCOPE-WALL | PART | tests/smoke/security-guards.spec.ts | Staff walls exist; no attack tests asking each chat for payroll, bank or revenue | S | no |
| MB14 | STAFF-CALL | GATED | src/lib/team/polls.ts | DECISION: staff forecasts on a staff-facing screen | M | yes |
| MB15 | POS-GOAL | PART | src/lib/aria/goals/progress.ts | Measured goals done; no matched baseline or one change a week | M | no |
| MB16 | RECOVERY-POSTURE | GATED | docs/aria/MATCH-AND-BEAT-PLAN.md | DECISION: D11, weekly goodwill allowance | M | yes |
| MB17 | NAMED-ROLES | DONE | src/lib/aria/agents/roles.ts | - | - | no |
| MB18 | HOLDOUT-PROOF | GATED | src/lib/staff/roster-price-ledger.ts | DECISION: D13, holding some customers or days untouched | L | yes |
| MB19 | LEDGER-FLOWS | DONE | src/lib/inbox/flow-runner.ts | Margin guard missing; belongs to MB6 | - | no |
| MB20 | ANSWER-LINE | GATED | src/lib/voice/telephony/phone-brain.ts | DECISION: D15, phone provider, plus Plivo and speech keys | M | no |
| MB21 | DELIVERY-TO-DOOR | GATED | src/app/dashboard/delivery/page.tsx | DECISION: D16, matching delivery customers to loyalty | M | yes |
| MB22 | CLEAR-THE-SHELF | GATED | src/app/pos/eod-markdown/page.tsx | DECISION: D17, offers to regulars. Expiry tasks and markdowns exist | M | no |
| MB23 | ACCOUNT-NEXT | GATED | src/app/dashboard/financing/page.tsx | DECISION: D18, which money product comes first | L | yes |
| MB24 | PARTNER-RESALE | GATED | docs/aria/MATCH-AND-BEAT-PLAN.md | DECISION: D19, accountant tier | S | no |
| MB25 | HARDWARE-MEMBERSHIP | GATED | docs/aria/MATCH-AND-BEAT-PLAN.md | DECISION: D20, device and membership | S | no |
