# RUN-FEEDBACK-LEARN-1 — a 👍/👎 now counts

Branch `feedback-learn-1` (worktree `/home/claude/wt/fblearn`, from `main` 469e764). Autonomous run.
Never pushed (brief). No DDL. `npm run build` skipped (brief).

## SUMMARY (top — written last)

_(filled in at the end of the run)_

## PREFLIGHT — live, read-only (Supabase nxfzippunqvqsvkmwtjv, 21 Dec 2026)

| object | live state |
|---|---|
| `aria_message_feedback` | 10 columns; UNIQUE `(conversation_id, message_ts, user_id)`; CHECKs rating up/down, reason ≤ 500, reason_code ∈ 4 codes, reason_code only on down. **0 rows** (nobody has rated yet). |
| `aria_business_memory` | kind CHECK includes `house_rule`; source_type CHECK = conversation, action_outcome, signal, manual, owner_stated, onboarding; `sensitivity` normal/sensitive; `owner_edited_at`, `source_conversation_id`, `superseded_by`, `deleted_reason`. 0 `house_rule` rows. |
| `aria_standing_rules` | effect deny/require_approval/allow; domains ⊆ money/people/growth/supply/compliance; `status` proposed/active/paused/retired; **active needs confirmed_by + confirmed_at** (CHECK). 0 rows. |
| `aria_privacy_settings` | memory_enabled, memory_paused_at, memory_sensitive_opt_in, … |

**Contradiction logged (the code wins):** the brief offers `aria_standing_rules` as a home for a
"house rule/standing preference" from 👎s. Its CHECKs say it is an **action-gating** table (deny /
require approval / allow an action kind or domain, optional money cap) — a rule like "always include
GST in takings" has no effect, domain or action kind to put there. The answer-preference home is
`aria_business_memory kind='house_rule'` (house-rules.ts; read by every lane's house-rules block).
P2 proposes there.

## PHASE 1 — a 👎 reaches the next turn of the same chat

**SCOPE.** `lib/aria/ask/feedback-learn.ts` (new): `previousAnswerTs` (last LIVE assistant message —
also the answer a regenerate replaces), `pickPreviousAnswerFeedback` (matched by instant; a 👎 from
anyone beats a 👍), `feedbackFact` (RULE 19: the fact, the reason label, the owner's note, then
"correct what was wrong … or ask one short question"; **'' for 👍 and for none**),
`turnFeedbackFact()`, `loadPreviousAnswerFeedback` (business-scoped; one indexed read of 👎 rows for
this chat; the thread is read only when the chat has a 👎; never throws, logs and runs without it).
`privacy/turn-scope.ts`: additive `feedback` slot + `setTurnFeedback`/`turnFeedback` (same shape as
the goal). Ask route parse: reads it **in parallel** with the privacy read, sets the scope. Lanes:
main, general, council append `turnFeedbackFact()` beside `turnGoalFact()`.

**Found while proving it — the slim lookup path.** The first eval run was red for the main lane:
a DATA LOOKUP ("What did I take today?") replaces `systemPrompt` with `slimSystemPrompt()` (cached,
byte-identical), so anything appended to the full prompt never reaches it. That is the exact question
an owner is most likely to 👎 ("the number is wrong"). Fixed the way venue facts already travel on
that path: the 👎 fact is appended to the **user prompt** (one extra text block with attachments), the
cached system prompt untouched. **The same gap exists for `talkStyleFact` and `turnGoalFact`** on the
slim path (a goal's instructions never reach a data lookup) — not fixed here, listed under discovered.

**Private chats.** The read is per thread at turn time, so it works inside a private chat; nothing in
P1 writes anywhere.

**NOT-SCOPE.** No prompt change for 👍. No other lanes (inventory_agent, multi-domain, deliverable do
not carry the goal or talk style either — the rail is "every lane that carries the goal").

**VERIFY.** `feedback-learn.test.ts` — 16 tests (fact wording, 👍/none → '', turn scope, previous =
last live answer, superseded skipped, earlier-answer 👎 does not leak forward, +00:00 vs Z, 👎 beats 👍,
no-👎 path reads one table only, business_id on both reads, failed read → null + logged, prompt-site
rail for the 3 lanes + the route). **Eval tasks** (`evals/ask/tasks-feedback.ts`, topic `feedback`,
7 tasks): main lookup 👎 (fact + reason + note + correct-or-ask), main lookup bare 👎, main 👍 (nothing),
main none, main advice 👎 (full prompt), general 👎, general 👍. The eval's `lane()` runs a task that
carries `turnFeedback` inside a turn scope (additive; other tasks unchanged).

**Mutation checks (all red):** `feedbackFact` answering a 👍 → 1 unit red + eval `main-up`,
`general-up` red; drop `turnFeedbackFact()` from general → rail red + eval `general-down` red; the
slim-path fix absent (first run) → eval `main-down`, `main-down-bare` red.

**SWEEP.** Prompt sites carrying `turnGoalFact()`/`talkStyleFact(`: 3 (main, general, council) — all 3
carry it. `slimSystemPrompt(` callers: 2 (main — fixed; `evals/reliability-answerer.ts` — an eval
answerer, not a live lane, left).

**Gates.** tsc 0 · vitest 554 files / 4867 tests green · eslint (11 changed files) 0 · eval:ask
**307/328** pass^5 (floor 300; baseline on this tree before P1 300/321 — +7 new tasks, all passing;
`BASELINE_FLOOR` not raised, it is a shared line other sessions edit — raise to 307 at merge) · canon
rail (working tree) pass. Build skipped (brief).

**Cost (RULE 11).** No LLM call added. Tokens: ~70–110 input tokens on the turn after a 👎 only.
DB: +1 indexed read per turn of an existing thread; +1 thread read only when the chat has a 👎.

Commit: `0acaf27`.

## PHASE 2 — across chats: repeated 👎s → a PROPOSED house rule the owner confirms

**SCOPE.**
- `lib/aria/feedback/downvotes.ts` (new) — a business's 👎s joined to question + answer (+ model,
  provider, anchors, incomplete) — **private chats excluded at the thread read**; a failed read is
  `{ ok:false }`, never "none". Shared by P2 and P3.
- `lib/aria/feedback/rule-proposals.ts` (new) — **code-first, no model call**: keyword topics (GST/BAS,
  staff, margins, stock, customers, takings, products, dates; most specific first), the dominant reason
  code, and three note phrases (GST, gross/net, which dates) pick a rule from a **fixed wording set**
  (never a figure). A cluster = **≥ 3 distinct answers** about one topic in 90 days.
  `proposeRulesFromFeedback` (gated by `memoryWriteGate` — memory paused / settings unreadable → nothing;
  sensitive cluster → skipped unless opted in, then `sensitivity='sensitive'`), `listProposals` (count
  measured at read; **null = unknown, never 0**), `confirmProposal`, `dismissProposal`.
- **Storage, no DDL:** PROPOSED = `aria_business_memory` kind `house_rule`, source_type `signal`,
  **is_active false**, topic `feedback:<topic>`. Never a duplicate: an open proposal or active rule for
  the topic blocks it; a dismissed one is re-proposed only after 3 NEW 👎s. CONFIRM (owner only) →
  active, `owner_stated`, `owner_edited_at`, confidence 1, importance 9 (createHouseRule's values), the
  owner may reword. DISMISS → `deleted_at` + `deleted_reason='owner_dismissed_proposal'` (soft).
- **Trigger: on write** — `POST /api/aria/ask/feedback` hands a saved 👎 in a non-private chat to the
  proposer via `waitUntil` (after the response; never delays/fails it; conv select gains
  `is_incognito`). No cron, no vercel.json change (the brief allowed nightly OR on-write).
- `GET/POST /api/aria/memory/proposals` (new; withBusinessContext + validateBody).
- `/api/aria/memory`: the `paused` list excludes proposals (`.or('kind.neq.house_rule,source_type.neq.signal')`),
  and PATCH refuses (409) to edit/resume an inactive `house_rule`+`signal` row — so "Resume" can never
  activate a suggestion around the confirm path. Additive; zero such rows existed before.
- UI: `components/aria/RuleSuggestions.tsx` (new, mobile-first: full width, wrapping, 44 px targets) —
  "You've marked 3 answers about takings wrong. Make this a house rule? “…”" with **Make it a rule /
  Change wording / Not now**. On *What Aria remembers* (refreshes the list on a decision) and, one at a
  time, above the Ask composer (never in a private chat; re-read after a 👎 and after each answer).

**Contradiction logged:** `aria_standing_rules` is action-gating (see preflight), so it was not used.

**Why a proposal can never reach a prompt (sweep):** `from('aria_business_memory')` in 15 non-test
files; every reader that feeds a prompt filters `is_active = true` (business-context ×2, recall,
ax-context, hypothesis/generate, aria-os/status, house-rules list, memory-writer dedupe, extract dedupe,
pattern-memory, memory-consolidate); `aria_memory_recall()` enforces active. `listHouseRuleHistory`
reads all versions for the audit view only.

**Live proof (rolled-back DO block, Sip):** insert the proposal row → CHECKs accept it; the open-proposal
filter finds 1; the prompt reader's filter finds **0**; the guarded confirm update → active 1. Raised
`ROLLBACK proposals=1 reader_sees_proposal=0 active_after_confirm=1` — nothing stayed.

**VERIFY.** `rule-proposals.test.ts` (21), `memory/proposals/route.test.ts` (5), feedback route +2.
**Mutation checks (all red):** proposal written `is_active: true` → 2 red; MIN_CLUSTER 3→2 → 3 red; drop
the memory gate → 1 red; drop `is_incognito=false` in loadDownvotes → 1 red; drop the PATCH proposal
guard → 1 red.

**Gates.** tsc 0 · vitest 556 files / 4894 tests · eslint 0 · eval:ask 307/328 (floor 300) · canon pass.

**RULE 11.** No model call ($0/business/day). A Haiku summary was not needed.

**NOT done.** Not exercised in a browser (cloud browser excluded). Check by hand: 👎 three answers about
takings in ordinary chats → the card appears above the composer after the next answer and on *What
Aria remembers*; "Make it a rule" → it shows under house rules and the next answer follows it.
No nightly pass (on-write covers it; a nightly re-run would only matter for 👎s rated while memory was
paused — deliberate: those should not be learned from).

Commit: `fa49e98`.

## PHASE 3 — each 👎 exportable as a draft eval case (`npm run eval:from-feedback`)

**SCOPE.** `lib/aria/feedback/eval-export.ts` (new): `downvoteToDraft` = stored 👎 (loadDownvotes — private
chats excluded) → `buildFeedbackSnapshot` → `toEvalCaseDraft` (the shape feedback-snapshot.ts already
defined; used, not re-written) + owner reason/note, model, provider, incomplete flag, rated-at and a
thread ref; `renderReview` = the markdown a person reads ("Drafts only — not in the eval floor", a
`good` slot per case). **Emails and phone numbers are masked** in question, answer and note; no user ids.
`scripts/eval-from-feedback.ts` + `package.json` `eval:from-feedback`: `--business=<uuid> [--days=90]`,
loads `.env.local` if present, **read-only**, writes `scripts/out/eval-drafts/feedback-<id8>-<date>.{md,json}`
(`scripts/out/` is already gitignored → never pushed). Exit 0 written · 1 read failed · **2 could not run**
(no id / no env) — never a silent success.

**NOT-SCOPE.** Nothing is added to `evals/ask/*.ts` or the floor; no `good` is generated (that is the
human judgement feedback-snapshot.ts reserves for a person); no model call.

**VERIFY.** `eval-export.test.ts` (6): draft shape, masking, unreproducible → none, review text, the
script writes only under `scripts/out/eval-drafts` with no DB write and no eval-task path, the npm
script wiring. Ran the script here without env → `⊘ could not run … (.env.local)`, exit 2.
**Mutation checks (red):** masking removed → 2 red; output dir moved to `docs/` → 1 red.

**NOT done.** Not run against the live database: there is no service key in this environment, and
production has **0** feedback rows today anyway. To run: `npm run eval:from-feedback -- --business=ff5055a0-c351-4ada-817a-1804961035f3`.

**Gates.** tsc 0 · vitest 557 files / 4900 tests · eslint 0 · eval:ask 307/328 · canon pass.
