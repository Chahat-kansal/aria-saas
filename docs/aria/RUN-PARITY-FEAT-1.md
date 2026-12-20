# RUN-PARITY-FEAT-1 — feedback, private chats, files, goals + memory on the Ask surface

*Autonomous run (RULE 20), branch `parity-feat-1` off `main` @ `bd30dcf`, worktree `/home/claude/wt/feat1`.
Never pushed (per brief). No DDL. Design source: `reports/Claude feature parity for Aria.md` rows A8, A14,
A15, E1–E7, G1–G5, H2–H8 and `docs/aria/DDL-PACK-PARITY.md` (packs 02–05).*

## Summary
*(written at the end of the run — see bottom of file until then)*

## Preflight — live database, project nxfzippunqvqsvkmwtjv, 20 Dec 2026 (read-only SELECTs)

Everything the brief said was live, is live:

| object | verified |
|---|---|
| `aria_message_feedback` | 10 columns as in migration 02; unique (conversation_id, message_ts, user_id); CHECK reason only on down |
| `aria_conversations.is_incognito`, `.purge_after`, `.goal_id` | present |
| `aria_privacy_settings` | 7 columns as in migration 03 |
| `aria_purge_expired_incognito()`, `aria_memory_recall()` | both present |
| `aria_tenant_files` (+ `goal_id`) | 18 columns as in migrations 04/05 |
| bucket `aria-files` | present, `public = false` |
| `aria_goals` | 15 columns as in migration 05 |
| `aria_business_memory` new columns | `embedding`, `embedding_model`, `sensitivity` (default 'normal'), `owner_edited_at`, `goal_id`, `source_conversation_id` |
| memory CHECKs | kind now includes `house_rule`; source_type includes `owner_stated`, `onboarding` (pack 01 applied too) |
| `vector` extension | 0.8.0 |

Helpers that already existed and were reused rather than rebuilt (RULE 16 #3/#4):
`withBusinessContext` (ownership), `upsertConversation` / `attachTurnExtras` / `withTurnExtras` (turn
persistence), `renderPath` (thread branches), the cron dispatcher (`runDispatcher`), the existing
"What Aria remembers" page and `/api/aria/memory`, `extractAndStoreMemories` / `persistMemories`.

## PHASE 1 — thumbs up/down on every answer (A8) → aria_message_feedback → the fix list

**Key decision — what a rating is keyed on.** The table keys on the stored assistant message's `ts`.
The client cannot know it for a fresh answer, and the two alternatives were measured and rejected:
position in the client's turn list drifts (the receipt reader, plans and gate replies put turns on
screen that were never stored), and content equality fails because main.ts stores `historyContent`,
not the `response` the client receives (turn-persistence.ts documents the same trap). So the spine
reads the stamp back after the lane stored its answer and adds it to the body as an **additive**
`message_ts` (`RunTurnOptions.stampAnswer`, route passes `readAnswerStamp`). Consumer test (RULE 20):
every consumer of `/api/aria/ask` is in this repo; additive; an older bundle ignores it. Cost: one
read of the thread row per answered turn. A turn that stored nothing gets no stamp and **no thumbs**
— never the previous answer's.

- `POST /api/aria/ask/feedback` — validates (mirrors the CHECKs; a note over 500 chars is refused, not
  truncated), reads the thread **inside the business** and refuses a stamp that is not an assistant
  answer in it (404), upserts on (conversation_id, message_ts, user_id) using the STORED stamp.
- `GET ?conversation_id=` — the owner's ratings for a reopened thread (matched by instant: Postgres
  returns `+00:00`, the JSON holds `Z`).
- `GET ?backlog=1` — down-votes with question + answer excerpt; **private chats excluded**; the 👍
  count is `null` (unknown) if its read fails, never 0.
- Ask surface: 👍 / 👎 in the answer's action row; 👎 opens an optional reason (3 codes + other, note).
  The row now wraps for a 500px phone.
- AI usage page (`/dashboard/settings/ai-usage`): **"Answers you marked 👎"** — the eval/learning
  backlog the founder reads, with "Open chat →".

**Live proof (rolled-back DO block, Sip):** two upserts for one answer → **1 row**; a reason code on a 👍
→ **23514** `aria_message_feedback_reason_only_on_down`. Raised an exception at the end, so nothing stayed.

**Mutation checks (all went red):** drop the backlog's `.eq('is_incognito', false)` → 1 red; drop the
"not an answer in this thread" 404 → 1 red; disable the spine's stamp → 1 red.

**Not done:** not exercised in a browser (no session in this environment — the cloud browser was
excluded by the brief). What to check by hand: answer a question, tap 👎, pick a reason, Send; reload
the thread — the 👎 is still selected; the AI usage page lists it.
