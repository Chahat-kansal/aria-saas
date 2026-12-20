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
