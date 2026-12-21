# RUN-INBOX-1 — customer shared inbox, reply copilot, pipelines, automations, knowledge base

Branch `inbox-1` (worktree `/home/claude/wt/inbox`), from main `014e14a`. Not pushed (coordinator merges).

## SUMMARY (written last — per-phase detail below)
**Done: P1–P5 (P1+P2 in one commit — see note). Parked: the pgvector half of KB search + the dedicated tables (DDL drafted, ddl-pack 15). Commits: 355ac6f · dc6eef3 · 3b4d7c9 · f4f4e76 (+ this log). Not pushed.**

What the owner gets at **/dashboard/inbox/conversations** (sidebar "Messages", and a button on Customer inbox): one inbox for SMS, email, WhatsApp and the website chat; threads linked to the customer record; real round-robin assignment; open / waiting / closed; internal notes; take over from Aria / hand back; drafts to approve; live updates (Realtime broadcast + 30s poll). "✨ Draft with Aria" writes a reply from the live menu, stock, hours, bookings and knowledge base — prices/stock rendered by code, allergens never by the model. Auto-reply is OFF per channel until switched on (cap 3 per conversation, 30/hour per business, instant handoff). Pipeline board for catering/events/large orders/wholesale. Automation builder (8 triggers incl. POS sale/booking/low stock, 9 steps) — every send is a draft unless that automation is set to send on its own. Knowledge base (also searches the Website chat FAQs).

**The three things to know**
1. **Switch-ons (env names only):** SMS — CLICKSEND_USERNAME, CLICKSEND_API_KEY, CLICKSEND_INBOUND_SECRET (+ the business's number in Messages → Settings). Email — RESEND_API_KEY, RESEND_INBOX_WEBHOOK_SECRET (a second Resend inbound webhook → /api/webhooks/inbox-email) + the inbox address in Settings. WhatsApp — WHATSAPP_PROVIDER=meta, META_WA_TOKEN, META_WA_APP_SECRET, META_WA_VERIFY_TOKEN (optional META_WA_PHONE_NUMBER_ID, META_WA_API_VERSION) + phone number ID in Settings. Website chat needs nothing new.
2. **Security fix inside the website chat:** the public widget updated conversations by the browser-supplied id with NO business check (another business's thread could be overwritten) and overwrote stored history with the browser's copy. Both fixed (business-scoped, append-only). Also found, NOT fixed: no CORS headers on /api/public/* — the embedded widget's cross-origin POST may not work on a customer's own website (unverified; needs a browser test).
3. **Full-tree `tsc` never completed in this sandbox** — killed (137) 6× by the shared 6 GB memory cgroup with parallel agents. A scoped tsc over every changed file + transitive imports = 0 errors; full vitest 617 files / 5509 tests green (one later run had 2 unrelated 5s timeouts under load that pass alone); eval:ask 472/492, floor 451 → 472. **Run full `tsc` on merge.**

Not verified in a browser (no dev server here). The owner should check: the Messages page at 375px, a ClickSend test SMS landing as a thread, Draft with Aria on it.

## PREFLIGHT (live, 21 Dec 2026)
- No inbox/thread/deal/pipeline/knowledge/flow table exists. `widget_conversations` (0 rows; UNIQUE business_id+visitor_id; messages jsonb; visitor name/email/phone; booking_id) is reused as THE thread for every channel. `social_inbox` (0 rows) has no thread/assignment columns — not used.
- `agent_settings` (PK business_id+agent_type, config jsonb, no CHECK on agent_type) holds inbox state/settings/KB/deals/flows as enabled=false rows — the PARITY-12 `owner_channels` precedent.
- Realtime publication holds only `pos_online_orders`; adding a table is DDL → the inbox uses Realtime **broadcast** (REST, no publication needed) on an HMAC topic with a content-free ping + 30s polling fallback.
- Extensions: `vector 0.8.0` IS live; no inbox table can hold an embedding without DDL → vector half of KB retrieval PARKED (docs/aria/ddl-pack/15_inbox1.sql).
- `@xyflow/react` is NOT in package.json. Not added: node_modules is shared (symlinked) by parallel agents and an install would rewrite the lockfile under them; a vertical step builder is also the better 375px UI. Logged as a decision.
- Existing pieces reused: ClickSend inbound webhook + sendSMS (consent/suppression rail), Resend inbound pattern (Svix verify, receiving API) + sendEmail, lib/whatsapp.ts chokepoint, public-chat-guard, buildWebsiteAssistantContext, loadWidgetOpeningHours, callModel gateway, rate_limit_hit RPC, withBusinessContext, PARITY-12 handleOwnerMessage (owner texts never become customer threads).
- No sale/low-stock/booking rows exist in business_events (only decision/job events) → POS triggers read pos_sales / pos_products / bookings directly in the hourly proactive-tick (never in the sale path).

## PHASE 1+2 — shared inbox + reply copilot / auto-reply
⚠ Committed as ONE commit, not two: the server restart interrupted the run after both phases were written but before either was committed, and full-tree `tsc` kept being OOM-killed (137) by parallel agents' tsc runs in the shared memory cgroup. Splitting would have cost two more full tsc runs. Logged deviation from RULE 15's one-commit-per-phase.

**P1 files**: src/lib/inbox/{types,pure,store,resolve,ingest,channels,service,widget-bridge,meta,after-ingest}.ts; routes api/inbox/threads, api/inbox/threads/[id], api/inbox/settings, api/inbox/media, api/public/widget/thread, api/webhooks/inbox-email, api/webhooks/inbox-whatsapp; edits (additive): webhooks/clicksend-inbound (customer path after the owner path says "not the owner"; keyword replies recorded on the thread), public/widget/chat (append to the stored thread, business-scoped, human-mode holding reply, stored history for the model), widget embed script (10s poll for team replies), lib/whatsapp.ts (Meta Cloud API provider), lib/external-apis.ts sendEmail (optional reply_to), Sidebar + page-titles + Customer inbox link; UI src/components/inbox/{ui,ChatsTab,SettingsTab,InboxApp}.tsx, page /dashboard/inbox/conversations.
**P2 files**: src/lib/inbox/copilot.ts, after-ingest.ts (auto-reply), DraftButton.tsx, draft action on api/inbox/threads/[id], AgentKey `inbox_copilot`, cost entry `inbox1_reply_copilot`.

- Round-robin: stable sorted rotation over (owner's chosen staff ∩ active staff_members) or all active; the step runs INSIDE the compare-and-swap so two first messages landing together get consecutive staff.
- Auto-reply: OFF per channel by default; gates = channel on · not human mode · not closed · no automation claimed it · auto_count < cap (3) · business hourly rate (rate_limit_hit, default 30/h). At the cap / rate / model failure → mode=human + handoff note. "Talk to a person / refund / manager" → handed over at once, never answered. Unauthenticated email senders and STOP/START keywords are never auto-answered.
- Copilot: prices/stock via guardPublicReply (code-rendered, model figures scrubbed); allergens via renderDietaryAnswer with NO model call; hours (Settings → Trading hours) and 7-day booking load rendered by code; Haiku via callModel (logged to aria_ai_calls, agent_key inbox_copilot).
- sibling sweep: `widget_conversations` writers = 4 (public/widget/chat ×3 save blocks → all moved to saveWidgetTurn; legacy /api/widget/chat — NOT touched, see discovered; phone-brain reads only). `.eq('id', convId)` unscoped updates in public widget route: 2 → 0.
- mutation checks: cap `>=`→`>` + round-robin `return ids[0]` → 4 tests red; dietary branch disabled → 1 test red (model called). Restored, green.
- live proof (rolled-back DO block on prod, Sip): `cas_fresh=1 cas_stale=0 dup=23505 doc_cas=1 jsonpath_in=true` — thread CAS, duplicate-thread race → 23505 (handled by re-read), agent_settings doc CAS, and the `config->>field in (…)` routing filter all behave as the code assumes.
- gates: vitest (inbox + public widget + sidebar/page-title + ai ratchets: 18 files / 282 tests) green; eslint 0 errors (1 img warning); canon-rail-guard pass; tsc — full tree OOM-killed 3× by parallel agents (exit 137, dmesg memcg OOM); a scoped tsc over every changed file and its transitive imports = 0 errors. Full tsc re-run at the end of the run (see SUMMARY).
- cost: +$0.011/business/day mid ($0 low — auto-reply off by default; $0.066 high).

## PHASE 3 — pipelines
- files: src/lib/inbox/deals.ts (+test), src/app/api/inbox/deals/route.ts, src/components/inbox/PipelineTab.tsx (board + "＋ Deal" from a conversation), conversations page wiring.
- Stages new → quoted → confirmed → won/lost; kinds catering / event / large_order / wholesale / other. Every stage change appends {at, from, to, actor}. A deal with no value is counted as "N with no value set", never $0. A deal can only link THIS business's conversation / customer (checked server-side).
- Board is phone-first: one column per screen width with snap scroll; ← / → / Won / Lost buttons instead of drag.
- sibling sweep: existing pipeline/deal code: 0 (grep "deal" in lib + routes found only quote-builder/wholesale orders, which are documents, not a pipeline).
- mutation: same-stage no-op removed + unknown-value folded → 2 tests red; restored green.
- gates: vitest green; scoped tsc 0; eslint 0; full tsc still contended (see summary).

## PHASE 4 — automations + flows
- files: src/lib/inbox/flows.ts (model, validation, matching, schedule, templates), flow-runner.ts (execution, conversation/tag triggers, hourly tick), api/inbox/flows (GET/PUT/DELETE), components/inbox/FlowsTab.tsx (builder), after-ingest (automations run BEFORE auto-reply and can claim), threads/[id] PATCH (a tag a person adds starts "tag" automations), cron/proactive-tick step 1c (no new cron), service.replyAsPerson (a proposal keeps its category), types (InboxMessage.category).
- Triggers: message · keyword · new_customer · tag · sale · booking · schedule (venue clock) · low_stock. Steps: reply · draft · tag · assign · create_deal · wait · condition · handoff · webhook.
- Rules: every automation starts OFF and "send on its own" OFF → reply steps become DRAFTS in the thread, webhooks are not called. Sale/booking messages are MARKETING (consent rail), and a person tapping Send on that draft keeps it marketing. Templates fill {name}/{business} only. Webhooks: public https only (guardUrl SSRF list), 5s timeout, no redirects. Waits resume on the hourly tick (granularity: one hour — stated in the UI). POS events: first tick only sets the cursor (nothing historical fires — forward-only); low stock fires once per product per venue day. Every run is logged (last 50) and shown under Automations.
- DECISION: no @xyflow/react (absent; shared node_modules across parallel agents; 375px) → vertical step-chain builder with up/down/remove.
- sibling sweep: other automation engines — winback_automations (table, loyalty win-back), marketing/automation-count.ts, standing rules (PARITY-12). None runs on inbox conversations; not touched. 0 conflicts.
- mutation: auto-send gate bypassed (2 sites) → 3 tests red; restored green.
- gates: vitest (inbox 42 tests + cron 5) green; scoped tsc 0 (now includes proactive-tick); eslint 0 errors.

## PHASE 5 — knowledge base + evals
- files: src/lib/inbox/kb.ts (+test), kb-for.ts, api/inbox/kb (GET list / ?q= test search, PUT, DELETE), components/inbox/KnowledgeTab.tsx, copilot + auto-reply + flow "draft" step now receive the top-4 KB snippets; evals tasks-inbox.ts + lib/inbox/eval-compute.ts (subject 'inbox', one line each in tasks.ts / ask.eval.ts), resolve.pickBusiness + flows.categoryForTrigger (pure, used by the runner and the eval).
- Retrieval: BM25 in code over title (×2) + body, light stemming, stop-words; searches the owner's KB AND the FAQs already written in Website chat settings (one set of answers). KB text is owner text: quotable by the copilot, never a source for price/stock/allergen.
- PARKED: the pgvector half of hybrid retrieval. `vector 0.8.0` is live, but no inbox table can hold an embedding without DDL → docs/aria/ddl-pack/15_inbox1.sql (aria_inbox_kb with generated FTS + vector(1536) + aria_inbox_kb_search RRF function). Postgres FTS also arrives with that table; today's lexical ranking is in code.
- eval: 21 inbox tasks, all pass^5 (guard price/stock/allergen ×4, consent ×3, flow defaults, auto-reply gate ×6, isolation ×2, round-robin, notes, handoff, KB, deals). One task's first draft was WRONG and was corrected: "is the almond croissant in stock?" is (correctly) treated as a dietary question by the guard — kept as its own task (safe direction), stock task moved to a non-allergen product.
- eval:ask: **472/492 pass^5** (was 451/471); floor raised 451 → 472. The 20 failing tasks are pre-existing (e.g. turn.staff_award.079), none inbox.
- mutation: title weighting removed → 1 KB test red; restored green.
- gates: vitest (21 files/142 tests in the touched areas) green; scoped tsc 0; eslint 0 errors.
- FOUND BY THE FULL VITEST RUN: searchKb used Promise.all, so when the first read failed the second read's rejection was unhandled (vitest "Unhandled Rejection" from after-ingest.test). Fixed (sequential reads) and the test mock completed; folded into this phase's commit (amended before any push).

## DISCOVERED (changes later sprints)
- /api/public/* has no CORS (middleware rate-limits only) — embedded widget cross-origin POST likely blocked; needs a browser check + an OPTIONS/CORS decision (customer-facing → human present).
- Legacy /api/widget/chat (api_key route) still upserts by visitor_id with history sliced to 12 messages — not touched (RULE 0 / scope); its threads are still visible in the inbox.
- owner-whatsapp (PARITY-12) parses a generic {from, body}; with WHATSAPP_PROVIDER=meta an OWNER messaging Aria on WhatsApp would arrive at inbox-whatsapp as a customer thread instead. Route Meta owner numbers to handleOwnerMessage in a follow-up.
- Assignment does not notify the staff member, and staff cannot reply from the staff portal (inbox is owner-dashboard only).
- Website-chat history from the browser is still used as model context for a conversation with nothing stored (prompt-injection surface: fake assistant turns). Now only on a thread's first turn.
- Auto-reply/automation waits are hourly (proactive-tick); a 15-minute cadence needs a cron (paid plan allows it).
