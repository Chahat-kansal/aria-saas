# RUN — PARITY-10 SKILLS & PERMISSIONS

Branch `parity-10-skills` (worktree `/home/claude/wt/skills`), branched from `main` at `984b5ef`.
Parity rows J1–J3, A18, I3, I5, L4, P2. Not pushed (brief: never push; the coordinator merges).

## SUMMARY (one screen)

**5 of 5 phases done, 1 part parked (tool-setting persistence — needs DDL 14).** Branch `parity-10-skills`,
not pushed. Commits: P1 `43bd0b2` · merge main `1166084` · P2 `93cf449` · P3 `423829d` · P4 `b8a62a7` · P5 (this).
eval:ask **401/421** (floor 362; 39 new tasks, all green). Every phase had a mutation check that went red.

**What Chahat can do now**
- Type **/** in Ask Aria: **/bas** (BAS prep + worksheet), **/order** (draft supplier order — nothing sent),
  **/roster** (next week rolled forward, award-priced — nothing saved), **/menu** (margins, thinnest first,
  unknown costs named), **/close** (end-of-day), **/reviews** (reply drafts — nothing posted). Code, not AI: $0.
- Do a job once, say **"save this as a skill"** → it gets its own **/slash**; edit its steps in plain words.
- Type **@** to pull a product, staff member, supplier or customer into the question; "Ask Aria about this"
  on a staff page does the same.
- **Aria's toolkit** page: every tool as Use freely / Ask me / Never (send and price tools never "freely"),
  which staff roles can use what, links to connections and staff roles.

**Three things to know**
1. **Apply `docs/aria/ddl-pack/14_parity10_tool_permissions.sql`** to switch on SAVING tool settings. Until
   then the toolkit shows the safe defaults and says changing them isn't switched on.
2. **URGENT, not fixed (money/compliance):** the BAS totals code (moved unchanged from the BAS export screen)
   counts an all-GST-free sale twice in G3. Needs its own small sprint; test documents it.
3. **Full-project `tsc` could not run here** (OOM, 8 GB box shared with other agents). Every phase passed a
   scoped tsc over all changed files and their imports; the full one first runs in the hook / Vercel build.

**Founder decision:** `save_extracted_receipt` still saves an expense straight from a receipt photo (as
before). Should its default be "Ask me"? One line in `permissions/index.ts` if yes.

---

## PREFLIGHT — what already existed (reports understate)

- `aria_skills` already carries `kind ('skill'|'agent')`, `allowed_tools text[]`, `data_scope jsonb`,
  `share_token` (ARIA-AGENTS-1a, applied live — checked via information_schema 21 Dec). 24 live rows, all
  `kind='skill', built_in=true` (the six personas × 4 businesses). No DDL is needed for skills.
- The six personas are injected by `strategies/main.ts` §4b; owner-built agents (`kind='agent'`) by the
  MS13 composer. Both untouched (RULE 0).
- GST-on-sales totals existed TWICE: `api/pos/bas-export` (stored tax breakdown, honest no-breakdown
  disclosure) and `agents/bas-agent.ts` (price × 1/11 and supplier_invoices × 1/11 for 1B). The skill uses
  the first, moved into `src/lib/bas/sales-totals.ts` so the route and the skill share one copy.
- Supplier order: `generateReplenishmentDrafts` (inventory/replenishment-agent.ts) — drafts only, never sends.
- Roster pricing: `hydrateShiftCosts` + `summariseRoster` (staff/roster.ts → award-pay engine).
- Cost: `resolveCostBatch` + `isCostUsableForMargin` (the canonical resolver and its back-calculated-cost rail).
- Revenue: `getRevenueSnapshot` (canonical venue-day revenue).
- Permissions: `pos/check-permission.ts` (`ROLE_PERMISSION_DEFAULTS`, `resolveRolePermissions`,
  `pos_custom_roles`). Ask's `withBusinessContext` resolves the OWNER's business only.
- No table for per-tool permission states exists (checked: businesses jsonb columns, `*permission*` tables).

## ENVIRONMENT NOTE — full-project `tsc` cannot run in this sandbox

`npx tsc --noEmit` on the whole project was OOM-killed (exit 137) five times, at heap 5.2–6.4 GB with up to
7 GB free (8 GB box shared with other agents). The gate used instead, every phase: a **scoped** `tsc -p`
over every file this branch changed or added plus `src/app/api/aria/ask/route.ts` (the pipeline's consumer),
following their imports (`/tmp/p10tsc.sh`). **The full-project tsc has NOT been run on this branch** — the
pre-push hook / Vercel build is where it will first run.

---

## PHASE 1 — Real job skills (J1)

**Changes**
- `src/lib/aria/skills/{types,registry,runners,invoke}.ts` (new) — a skill = instructions + allowed tools +
  output template + cost tier + a CODE runner. Six built-ins: `/bas` BAS prep, `/order` weekly supplier
  order, `/roster` next week's roster, `/menu` menu costing, `/close` end-of-day, `/reviews` review replies.
- `src/lib/aria/ask/strategies/skill.ts` (new) — the `skill` lane: runs the runner, records every figure in
  the turn's evidence ledger, and for BAS starts the worksheet through the BRAIN-8 artifact engine with the
  skill's own figures as the ledger (`EngineDeps.ledgerSources`), the same way the deliverable lane starts one.
- `pipeline/types.ts` (+1 lane `skill`), `anchors.ts` (its anchor-plan reason), `strategies/index.ts`
  (registered), `run-turn.ts` decide(): offered right after `pending_action` when the message starts `/word`;
  the lane DECLINES a word it does not know.
- `src/lib/aria-tools.ts` — `run_skill` tool (same runner), so the main lane can run a skill from plain words.
- `src/lib/bas/sales-totals.ts` (new) — the bas-export loop, moved; `api/pos/bas-export/route.ts` calls it
  (same JSON keys and order — asserted).
- `scripts/ai-cost-model.json` — `parity10_job_skills`: runners $0; only /bas's worksheet spends (existing
  artifact maker). Model total after: **AI as-is $1.5017/biz/day** (mid adds ~$0.007).
- Tests: `skills/skills.test.ts` (9); `types.test.ts` / `run-turn.test.ts` rewritten to 21 lanes / 29 exits
  (comments say why). Eval: `tasks-parity10.ts` (17 tasks, wired by one import line in ask.eval.ts).

**Grounding decisions**
- 1A is **unknown** when sales carry no GST at all (no breakdown and no tax_amount) — the export screen's
  rule sums those as $0, which the skill must not present as a GST total. Partial → "at least $X".
- 1B is always unknown (needs bills) — the bas-agent's supplier_invoices × 1/11 guess is not repeated.
- Menu margins: only costs that pass `isCostUsableForMargin`; others are named as unknown.
- Roster: rolled forward on the venue's wall clock (DST-safe, tested across 4 Apr 2027); inactive staff and
  approved leave dropped and named; unpriced shifts say "no pay rate", never $0. Nothing saved.
- Order: saved as DRAFT purchase orders through the existing engine; "Nothing has been sent" is stated.
- Reviews: deterministic drafts (thank / ask to get in touch / apologise) — no offers, no refunds, no $.

**Sweep** — GST-on-sales loops: 2 (bas-export moved into the shared helper; bas-agent.ts left — different
method, different consumer, listed). `Record<LaneName` totality sites: 1 (anchors.ts, updated).
Lane-count assertions: 3 (types.test ×2, run-turn.test ×1, updated).

**Mutation** — `noTax` forced to 0 → `p10.skill.bas.cafe` went red on 4 grades (1A eq, no-GST count eq,
"1A unknown" must, "never $0.00" mustNot). Restored → 17/17.

**Gates** — scoped tsc 0 (18 files) · vitest pipeline+strategies+agents+tool-schema 291/291, skills 9/9 ·
eslint 0 · canon-rail-guard pass · `eval:ask` **358/378 pass^5** (floor 323; all 17 new tasks pass; the 20
failures are the pre-existing bench failures) · full tsc OOM (see note) · hook: not run (no push).

**Found, not fixed — URGENT for its own sprint:** `summariseBasSales` (moved byte-identical from
bas-export) counts a sale whose breakdown is entirely GST-free TWICE in G3 (by `taxable_amount`, then again
by `subtotal`). Asserted as current behaviour in skills.test.ts with a comment. It changes a BAS figure, so
it is a money/compliance change → PARKED.

**Discovered** — the bench's `pos_sale_items` rows carry no top-level `business_id`/`created_at`, so the
replenishment engine sees no velocity in the eval ("10 products had no sales"); the order eval proves the
honest path and "nothing sent", not the sizing maths.

**Merge** — `main` (1ae9b49: sharing, connectors, proactive) merged into the branch after P1 (`1166084`).
Conflicts: run-turn.ts imports (both kept), ask.eval.ts task list (both kept, PARITY10 appended). The new
`/schedule` (PARITY-12) is offered to background_task; the skill lane DECLINES `/schedule` (unknown job), so
it still reaches its lane. eval:ask after merge **379/399** (floor 362; +17 new, all pass).

---

## PHASE 2 — Teach Aria a job (J2)

**Changes**
- `src/lib/aria/skills/taught.ts` (new) — "save this as a skill [called X]": the chat's USER turns (tenant-
  filtered read of `aria_conversations.messages`; superseded turns, acknowledgements and the teach command
  dropped) become the steps; a job slash in the chat (`/order`) becomes the skill's BASE; a slash of its own
  (never shadowing a built-in; `-2` on a clash); the 20-custom-skill cap the skills route already enforces.
- Stored with **no DDL**: an `aria_skills` row (kind 'skill', built_in false, allowed_tools `{}`) with the
  editable spec in `data_scope.taught` and the rendered steps in `system_prompt_addition`.
- `strategies/skill.ts` — teach path; and a taught slash with a built-in base runs that runner with the
  owner's steps listed on top. A taught slash with no base declines → main lane.
- `strategies/main.ts` §4b — a taught row is never in the always-on persona block; it joins the prompt
  only on the turn its slash is used ("THE OWNER RAN THEIR SAVED SKILL"). Read limit 8 → 28 so taught rows
  cannot crowd out the 8 roles/agents (those are still capped at 8 — RULE 0, nothing reduced).
- `answer-council.ts` — the council's skill read excludes taught rows too, and now reads its error.
- `api/aria/skills` — GET adds `taught` per row and `job_skills` (additive; reads its error now); PUT accepts
  `steps` for a taught skill (steps + instructions + description move together) and reads the update error.
- `SkillPicker.tsx` — "Jobs Aria does for you" (Run puts `/slash` in the box; tap a card for instructions,
  what it reads, what it gives, its cost), taught skills show **Run /slash** and **Edit steps** (plain-words
  textarea, one step per line, 16px so iOS does not zoom, 44px buttons). Taught rows are not "active role"
  chips. `AskAriaTransition` passes `onRun` (one line).

**Decision** — saved immediately rather than staged as a confirm card: the owner asked in so many words,
it is Aria-internal configuration that sends/spends/changes nothing, and it is reversible on the sheet.

**Sweep** — readers of `aria_skills.system_prompt_addition`: 2 (main.ts, answer-council.ts) — both exclude
taught rows. Writers: 3 (skills route, action-executor create_agent, taught.ts) — none affected.

**Mutation** — dropped `.eq('business_id', …)` from the conversation read → `skill-lane.test.ts` "reads only
THIS business's chat" went red (1). Restored → 5/5.

**Gates** — scoped tsc 0 (26 files) · vitest ask/*, skills, council 414/414 · eslint 0 · eval p10 21/21 ·
canon-rail-guard: see P2 commit (it diffs commits, not the working tree).

---

## PHASE 3 — `/` and `@` in the Ask composer (A18, J3)

**Changes**
- `src/components/ask-aria-ax/ComposerAssist.tsx` (new) + `composer-tokens.ts` — typing `/` as the whole box
  lists the job skills and the owner's taught skills (from /api/aria/skills); typing `@word` searches this
  business's products, staff, suppliers and customers (200 ms debounce). Tap to pick: 44 px rows, the list
  sits above the box, picked records are removable chips (44 px remove target), Close, Escape. Honest states:
  searching / the search failed / nothing called "x".
- `AskAriaTransition.tsx` — one state (`mentions`), the component inside the box, `mentions` sent with the
  question as `{ type, id }` only and cleared after sending; the placeholder says "/ for skills, @ for a record".
- `src/app/api/aria/mentions/route.ts` (new) — withBusinessContext (owner's business, server-resolved), 5 of
  each kind, ilike with `%`/`_` escaped.
- `src/lib/aria/mentions.ts` (new) — `parseMentions` (known types, uuid ids, dedupe, cap 8, never refuses a
  turn), `mentionContextBlock` re-reads each by id AND business id with the MINIMUM fields (staff: name, role,
  employment type, status; customers: name, visits, spend, last visit — never pay, bank, TFN, visa, phone,
  email, notes), names a record that did not resolve instead of guessing.
- `api/aria/ask/route.ts` — `mentions` accepted (JSON and multipart), passed as `ParsedTurn.mentions`.
- `run-turn.ts` — `TurnInput.mentions`; a mentioned question skips the general lane and the council (only
  main is handed the records). `strategies/main.ts` — appends the block after the feedback fact.

**Sweep** — places a turn's input is built: 2 (ask route parse, proactive/ask-text.ts — the latter sends no
mentions, so the field is optional). Lanes that would answer without the block: general + council (both skipped).

**Mutation** — (1) dropped `business_id` from the product re-read → the tenant test went red (1). (2) forced
`hasMentions=false` → the decide() test went red (1). Both restored.

**Gates** — scoped tsc 0 (32 files) · vitest src/lib/aria + api/aria + components 2447/2448 — the one failure,
`goals.test.ts` "pause → inactive", passes alone (26/26) and on the unchanged tree: load-dependent flake, not
this phase · eslint 0.

**NOT done** — no keyboard arrow-key navigation in the lists (tap and Enter-to-send only); the classic Ask
page (`/dashboard/ask-aria/classic`) does not get `/`/`@` (it is the retired surface).

---

## PHASE 4 — Per-tool permissions, staff role gates, Aria's toolkit page (I3, I5, P2, L4-partial)

**Changes**
- `src/lib/aria/permissions/index.ts` (new) — `TOOL_CATALOGUE` (all 31 of Aria's chat tools, kept total by a
  test against ARIA_POS_TOOLS), modes `read | ask | never`, **the ceiling** (send / money tools are only ever
  `ask` or `never`; a stored `read` is read back as `ask`), **defaults = today's behaviour** (no setting → the
  gate stops nothing), `getToolPermission(businessId, toolName)` — **the shared entry point for PARITY-11**
  (an unknown tool name defaults to `ask`; its connector broker was NOT touched), `setToolPermission`,
  `makeTurnToolGate` (settings + asker role read once per turn, lazily), staff role gates via the EXISTING
  `ROLE_PERMISSION_DEFAULTS` / `resolveRolePermissions` (custom roles honoured).
- `strategies/main.ts` — the tool loop calls the gate after the connector tools and BEFORE the existing
  confirm gate (`GATED_TOOL_WRITES` lines byte-identical; overlay.test's assertions still hold).
- `strategies/skill.ts` — job skills obey the `run_skill` setting (Never → off; Ask → "send `/x go ahead`")
  and the asker's role (e.g. `/roster` needs can_manage_staff).
- `api/aria/permissions` (new, owner-only via withBusinessContext) GET/PUT; `dashboard/aria/toolkit` (new):
  jobs (cost, role needed), tools grouped "reads / makes / changes or sends — always needs your OK" with
  44 px Use freely / Ask me / Never radios (Use freely not offered for send/money), roles matrix, link to
  `/dashboard/settings/connections` (PARITY-11's page) and to staff roles. Linked from the Skills sheet and
  `product-map.ts` (so Aria can point owners to it).
- **PARKED (persistence only):** `aria_tool_permissions` — SQL in `docs/aria/ddl-pack/14_parity10_tool_permissions.sql`
  (unique per business+tool, CHECK mode, CHECK the send/price ceiling, RLS owner policies). Until applied:
  reads → defaults (`saving_enabled: false`), the page says "Changing these isn't switched on yet — Aria is
  using the safe settings shown", PUT answers 503 with that sentence. Everything else works now.
- Eval harness (additive): LaneTask `extraRows`, `mentions`, `toolResultChecks`; the SDK mock records the
  tool_result blocks handed back to the model; harness grades them.

**Decisions**
- `save_extracted_receipt` (writes an expense straight from a receipt photo) keeps its current default
  (runs). Making it "Ask me" by default would change observable behaviour (RULE 0 / standing table) — the
  owner can now set it. **Founder decision listed below.**
- Role null (no POS-user link) does not narrow: Ask resolves the OWNER's business server-side, so a staff
  member cannot reach this lane today; the gate is there for when they can.

**Sweep** — tool-execution sites that run ARIA_POS_TOOLS for a chat: 1 (main.ts tool loop; gated). Other
`executePOSTool` callers (response-validator grounding tools, eval) are read-only internal checks — not gated.
Role helpers: 1 canonical (`pos/check-permission.ts`), reused — no new copy.

**Mutation** — (1) ceiling removed in `allowedModes` → permissions.test red (1). (2) main.ts `return
blockedByPermission` → `void` → eval `p10.perm.never` red (2 grades) and `p10.perm.ask` red (1); the control
stayed green (and its anti-vacuity "tool really ran" check passes). Both restored → p10 27/27.

**Gates** — scoped tsc 0 (39 files) · vitest src/lib/aria + api/aria + security + components 2591/2591 ·
eslint 0 · eval p10 27/27.

---

## PHASE 5 — The router gap PARITY-9 found (+ L4 "Ask Aria about this")

**Changes**
- `run-turn.ts` `BUSINESS_INTENT_RE` — four alternatives, each anchored to a trading PERIOD or the owner's
  own CUSTOMERS: "how did last week/month… go / compare", "compared with the week/month before", "this week
  vs last week", "my regular/best/loyal/repeat… customers", "customers/regulars who haven't been back /
  stopped coming in". Nothing removed or reordered.
- Eval: 7 business questions (classifier replayed as general) must not take the general lane; 5 controls
  ("How did the 1966 World Cup go?", "How was your week?", "Have you been back to Paris?", "Compare the
  iPhone 15 with the iPhone 14", "What is a regular expression?") must keep it.
- L4 (partial): `components/aria/AskAboutLink.tsx` — "Ask Aria about this" on a record sends
  `?about=<type>:<id>&label=` to Ask Aria, which makes it an @-mention chip and fills (does not send)
  "Tell me about @<name>". Placed on the staff member page; other record pages can drop the same link in.

**Mutation** — removed three of the four new alternatives → 5 of 7 gap tasks red (the other 2 are covered by
the remaining customer alternative). Restored → p10 route tasks 25/25.

**Gates** — scoped tsc 0 (41 files) · vitest src/lib/aria + src/app + src/components **3135/3135** ·
eslint 0 · **eval:ask 401/421 pass^5** (main floor 362/382; +39 new PARITY-10 tasks, all pass; the 20 failures
are the same pre-existing bench failures — none moved) · canon-rail-guard pass.
