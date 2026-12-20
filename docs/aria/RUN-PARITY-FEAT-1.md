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

**Gates (P1, run on the P1-only tree exported from the index):** tsc 0 · vitest 532 files, 4568 tests —
green after one fix (WALL 11 `route-input-rule` caught a raw `req.json()` in the feedback route; now
`validateBody` + zod). `route-exports.test.ts` cannot run outside a git checkout; re-run in the
worktree: 2/2. eslint 0 · eval:ask 45/45 pass^5 · canon rail pass · one-exit guard pass · provenance
guard pass. Commit `5c3c5fe`.

## PHASE 2 — private (incognito) chats (A14) + memory off / sensitive switch (A15)

**How a chat becomes private.** `POST /api/aria/ask/private` creates the thread row FIRST
(`is_incognito = true`, `purge_after = now + 30 days`, title "Private chat"); the surface then sends the
first question with that id. The ask route runs every turn in a privacy scope
(`lib/aria/privacy/turn-scope.ts`, AsyncLocalStorage with a mutable store) and its parse step marks the
turn private when the thread is incognito — **failing private** if the row cannot be read. Everything the
turn does afterwards, fire-and-forget work included, sees it. If the private row cannot be created the
surface sends nothing (sending it as an ordinary chat is the one outcome the owner asked us not to produce).

**What a private turn no longer writes** (the four things the DDL pack said the database cannot do):

| writer | how it is kept out |
|---|---|
| memory — `persistMemories` (extract + outcome + memory-extract cron), `maybeWriteMemory`, `extractAndStoreMemories` (gated BEFORE its model call) | `memoryWriteGate` |
| daily conversation summaries (`summariseConversation`, read by every later chat) | `memoryWriteGate` |
| `aria_ai_calls.request_summary` / `response_summary` | `privateSafe()` in `logAICallSafe` and both anthropic.ts insert sites → `[private chat]` |
| thread title model call | skipped; title is "Private chat" |
| `upsertConversation` INSERT fallback (thread read failed) | creates a PRIVATE thread, never an ordinary one |

**Where private chats no longer appear** (sibling rail test pins all 7): history list, thread search,
memory-extract cron, "recent conversations" in another chat's context, cached-answer reuse, POS ask
list, the 👎 backlog. Reopening by its own link still works (and shows the private banner after a
reload — `is_incognito` added to the single-thread read, additive).

**Purge.** `GET /api/cron/purge-incognito` → `aria_purge_expired_incognito(500)`, up to 10 batches,
dispatched nightly from **h17** (≈ 04:00 AEDT). No new vercel.json entry (RULE 4: added to an existing
dispatcher). Live proof (rolled back): an expired private chat → purged 1, gone, 1 id-only audit row
(`old_data` NULL); a fresh one kept; an incognito row without a purge date → 23514.

**Memory switches.** `GET/PATCH /api/aria/privacy` (validateBody; never writes over a row it could not
read). "Memory settings" card on *What Aria remembers*: **Aria remembers things** (on/paused — pausing
keeps everything, stops new memories AND stops Aria using them) and **Remember sensitive topics** (off
by default). Live proof (rolled back): paused with a date OK; paused without a date → 23514;
retention 45 days → 23514.

**One gate, every writer** (`lib/aria/memory/write-gate.ts`): private turn → no; settings unreadable →
no (fail closed); paused → no; incognito thread (crons) → no; sensitive (health, family matters, money
troubles, staff discipline — conservative keyword classifier) → kept only when opted in, stored with
`sensitivity = 'sensitive'`. Writers gated: 8 call paths in 6 files (extract.ts ×3 paths, memory-writer,
pattern-memory cron, causal-analysis cron, onboarding-seed, summarize). **Readers** honour it too:
`recallMemories`, business-context memories, hypothesis generation (paused → none; sensitive only if
opted in).

**Sibling sweep.** `from('aria_business_memory')` writers: 8 found; 6 gated; **2 deliberately not**:
`POST /api/aria/memory` (the owner typing a memory) and `house-rules.ts` (rules the owner states) —
the owner's own explicit act, not Aria remembering on its own. `from('aria_conversations')` readers: 20
files; the 7 that list/reuse chats now exclude private ones; the rest read one thread by id inside its
business (strategies, action, delete, thread rename/pin, settle-confirmed-action) or are the owner's own
export (`/api/account/export` — keeps private chats; it is their data until purged).

**Tests changed to assert the new behaviour (standing table, reasons written in each file):**
`memory-writer.test.ts` (live column list now includes the 05 columns), `gateway-truncation.test.ts`
(request_summary now goes through `privateSafe`), `thread-refresh.test.ts` (restore passes `isIncognito`).

**Mutation checks (all red):** `isPrivateTurn()` → always false: 5 red · drop the paused branch of the
gate: 2 red · drop the search route's incognito filter: 1 red (sibling rail) · drop `is_incognito: true`
from the private-chat insert: 1 red.

**Gates:** tsc 0 (needed a 5.6 GB heap; first two attempts OOM-killed by parallel sessions' tsc — not
code failures) · vitest 534 files / 4602 tests · eslint 0 · eval:ask 45/45 pass^5.

**Not done:** not exercised in a browser. The founder should check: tap 🔒 Private, ask something, see
the banner; the chat is not in the threads panel; *What Aria remembers* gains nothing from it.
`aria_ai_calls` rows written by the ~175 allow-listed direct inserters outside `logAICallSafe` were
swept for chat text: only anthropic.ts carries it (fixed); the others log ids/metadata.

**Commit `ca8bdf2`.** Canon rail · one-exit · provenance guards: pass.

## PHASE 3 — file library (E1–E5, E7): private bucket `aria-files` + `aria_tenant_files`

- **Saved from Ask.** Every file attached to a question (up to 5, ≤ 50 MB) is saved by the ask route's
  parse step — after the privacy mark, so a private chat's file gets the chat's `purge_after` — to
  `aria-files/<business_id>/<random>/<safe name>` and a row (fingerprint, original name, type, size,
  uploader, thread). Each save is time-boxed (8 s) and never fails the turn; every failure is logged
  (upload failed → nothing saved; row rejected → the orphan upload is removed). A re-attached library
  file is **deduped by fingerprint** (no second copy). A new chat's files are linked to the thread its
  first answer created (in the spine's `stampAnswer` step, owner-scoped, unlinked rows only).
- **Files view** — `/dashboard/aria/files` ("Your files"): search, Open / Download (a **60-second signed
  URL** minted by `GET /api/aria/files/:id` only after the row is proven this business's and servable),
  **Ask about it** (`/dashboard/ask-aria?attach=<id>` attaches it to a fresh question), **Remove** (asks
  first; `DELETE ?confirm=1` is a **soft** removal — status `deleted` + `deleted_at`; row and bytes kept).
- **Re-attach in Ask** — 📁 next to 📎 opens *Your files*; picking one fetches it through its signed URL
  and hands it to the composer as an ordinary File (same five-file cap, same notes).
- **Private chats.** Their files are never listed in the library; the nightly purge (h17) now also
  removes expired private-chat files' **bytes** from the bucket and marks their rows `deleted` — the
  30-day promise the owner was shown covers the files too.
- Product map gains "Your files" so Ask Aria can route "where are my files".

**Live proof (rolled back):** a valid row inserts; a path under another business's folder → **23514**
(`aria_tenant_files_path_is_tenant`); `status='deleted'` without `deleted_at` → **23514**; the soft
removal the route performs (both together) → ok. Bucket `aria-files`: `public = false`, limit
52,428,800; **0** storage policies name it (the browser cannot read it; only signed URLs).

**Mutation checks (all red):** drop `business_id` from `ownedFile` · drop the `confirm=1` check · make
DELETE a hard delete · drop the list's `purge_after IS NULL` — each 1 red.

**Gates:** tsc 0 · vitest 535 files / 4616 tests · eslint 0 · eval:ask 45/45 pass^5.

**Not done, and why:**
- **Real storage I/O not exercised** — this environment has no Supabase service key, so upload / sign /
  remove are proven against a recording fake and the bucket's live config, not a live object. First
  real check: attach a file in Ask, open *Your files*, Open it (link works for 60 s).
- **Hard delete of library files** (erasing bytes when the owner removes one) — deliberately not built:
  removal is soft, as the brief required; erasure belongs with the retention choices (pack 11).
- Anthropic Files API ids (`anthropic_file_id`) — not set; nothing here sends files to Anthropic's
  Files API (attachments still go inline, as before).
