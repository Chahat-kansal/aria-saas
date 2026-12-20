# RUN-PARITY-FEAT-1 — feedback, private chats, files, goals + memory on the Ask surface

*Autonomous run (RULE 20), branch `parity-feat-1` off `main` @ `bd30dcf`, worktree `/home/claude/wt/feat1`.
Never pushed (per brief). No DDL. Design source: `reports/Claude feature parity for Aria.md` rows A8, A14,
A15, E1–E7, G1–G5, H2–H8 and `docs/aria/DDL-PACK-PARITY.md` (packs 02–05).*

## Summary — for someone who has been away all day

**4 of 4 phases done, 0 parked. 4 commits on branch `parity-feat-1` (NOT pushed, per the brief):**
`5c3c5fe` P1 thumbs · `ca8bdf2` P2 private chats + memory switch · `dc8b6bc` P3 file library ·
P4 goals + memory (the branch head — its sha changes when this log is amended into it). No DDL; every table used was already live and was re-verified first.

| | what the owner gets |
|---|---|
| P1 | 👍/👎 under every stored Aria answer, with an optional reason; a **"Answers you marked 👎"** fix list on the AI usage page |
| P2 | **🔒 Private chat** — not in history/search/other chats' context, never remembered or summarised, not quoted in the AI log, deleted after 30 days (nightly). **Memory on/paused** and **sensitive topics on/off** switches |
| P3 | **Your files** — everything attached in Ask kept privately (60-second links), "Ask about it", re-attach from 📁 in Ask, remove (soft, asks first) |
| P4 | **Goals** — chats and files grouped under a goal whose instructions/target Aria follows; **What Aria remembers** now edits, pauses, resumes, forgets one, "Forget what Aria learned here" per chat; recall by meaning when an embedding key exists |

**The three things to know:**
1. **`npm run build` could not complete in this sandbox** — the Next build worker was SIGKILLed by the
   shared machine's memory limit (8 GB, other sessions running), twice the kind of kill tsc also hit.
   tsc (0 errors), the full unit suite (536 files / 4642 tests), eslint, eval:ask (45/45 pass^5) and all
   three pre-push guards are green on the final tree. **Run `npm run build` (read `BUILD_EXIT`) before
   this branch is pushed or merged.**
2. **Nothing was exercised in a browser or against real storage** (no session, no Supabase service key
   here; cloud browser excluded by the brief). Database behaviour was proven live with rolled-back DO
   blocks — including the first-ever real run of pgvector recall. What to tap through is listed per phase.
3. **Embeddings are inert until `OPENAI_API_KEY` is confirmed in Vercel.** Memory works without it
   (keyword recall); with it, memories are recalled by meaning. Cost: +$0.0027/business/day mid in the
   model, $0 until someone creates a goal.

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

**Commit `dc8b6bc`.** Canon rail · one-exit guards: pass.

## PHASE 4 — Goals (G1, G2, G5) + "What Aria remembers" (H2–H8)

### Goals
- `/api/aria/goals` (GET with chat/file counts — a failed count is `null`/"unknown", never 0; POST) and
  `/api/aria/goals/:id` (GET with its chats + files, PATCH). `validateGoal` mirrors every CHECK so the
  owner gets a sentence, not a 500. **No delete** — archive (stamps `archived_at`), pause, achieved.
- **Moving things into a goal:** `PATCH /api/aria/ask/thread {goal_id}` (additive; the goal must be this
  business's own and not archived) and `PATCH /api/aria/files/:id {goal_id}`.
- **Ask reads the goal.** The ask route's parse step loads the thread's goal (same row read as the
  privacy check — no extra query) or, for a new chat, the `goal_id` it was started with (additive body
  field, `z.unknown` so an odd value never refuses a turn), and puts it on the turn scope.
  `turnGoalFact()` is appended at **every** prompt site that carries `talkStyleFact` — main, general,
  council (a rail test pins the count equal). A new chat started in a goal joins it after its first
  answer (never a private chat).
- **GROUNDING-TEETH / RULE 19:** the block labels the target and starting point as *the owner's own*,
  and states as a fact that **no progress figure has been measured** — the model is given no gap to
  fill with an estimate.
- UI: `/dashboard/aria/goals` (create/edit with target · unit · starting point · dates · instructions;
  open a goal to see its chats and files, "New chat in this goal", add/take out library files);
  in Ask, a 🎯 goal selector beside 🔒 Private (hidden for private chats); `?goal=<id>` starts a chat in
  one; a reopened thread shows its goal (history read now returns `goal_id`, additive).

### Memory
- **Embedding provider:** OpenAI `text-embedding-3-small` via the EXISTING `embedText`
  (providers/openai.ts; 1536-d = the column width). It reads `OPENAI_API_KEY`. **Whether that key is
  set in production is unverified** — `aria_ai_calls` shows a successful OpenAI call on 19 Dec, but no
  `text-embedding-3-small` row ever. Built to work either way: no key / timeout / bad vector → the
  memory is stored with NEITHER embedding column (the CHECK requires both) and recall stays keyword +
  importance. `embedText` gained an additive `agentKey` so these are costed as `memory_embedding`.
- **Writers** (persistMemories, maybeWriteMemory, the owner's Add) embed when they can. **Recall**:
  `semanticRecall` → `aria_memory_recall()` (which itself enforces business, active, memory on,
  sensitive-only-if-opted-in) runs **beside** the context build in the main lane (not after it), drops
  matches under 0.35 similarity, and is merged ahead of the importance list; `recallMemories`
  (council) boosts meaning-matches. Every failure is `[]` and logged — never a failed turn.
- **The page** (`/dashboard/aria/memory`, upgraded in place): the Memory settings card (P2), inline
  **Edit** (the owner's words; `owner_edited_at`; the embedding is recomputed or CLEARED — a stale
  vector would recall the old meaning), **Pause / Resume** per memory (inactive, not deleted;
  superseded history can't be revived → 409), **Forget** (existing soft delete — now checks its error,
  RULE 7), badges for *sensitive* ("not used" while sensitive topics are off), *edited by you*,
  *recalled by meaning*, *from a chat*. A failed read now says "could not be read" (additive
  `read_error`; the route's status stays 200 for cached PWA pages — consumer test).
- **"Forget what Aria learned here"** in Ask's ⤓ menu → `POST /api/aria/memory/forget` — soft-forgets
  every memory from that chat (rows with `source_conversation_id` = it, and older extraction rows
  with `source_id` = it), asks first, and says how many (0 is said as "nothing to forget").

**Live proof (rolled-back DO block — the first real exercise of pgvector / HNSW / `<=>` in production,
which the DDL pack's local test had stubbed):** three embedded memories → recall by default returns
**2** (the sensitive one excluded) with the matching memory first; opted in → **3**; memory paused →
**0**; a goal with a metric and no value → **23514**; an embedding without its model → **23514**.

**RULE 11:** `memory_embedding` (≈ $0.00001/business/day mid; $0 with no key) and
`parity_feat1_goal_context` (≈ $0.0027 mid; $0 today — aria_goals has 0 rows) added to
`scripts/ai-cost-model.json`. Model total: **$1.2188 → $1.2215 /business/day (+$0.0027)**.

**Tests changed to assert the new behaviour:** `works/history.test.ts` and `thread-refresh.test.ts`
(openThread now also receives the thread's goal; order unchanged).

**Mutation checks (all red, 1 each):** drop the "no progress figure measured" line · drop the
archived_at stamp · drop the thread route's owned-goal check · drop general.ts's `turnGoalFact()` ·
ignore MIN_SIMILARITY · keep a stale embedding on edit.

**Gates:** tsc 0 · vitest 536 files / 4642 tests · eslint 0 · eval:ask 45/45 pass^5.

**Not done, and why:**
- **Goal progress is not computed.** The DDL says the tracked number "comes from the ledger, never
  typed by the model"; wiring metric → ledger query (revenue via `getRevenueSnapshot`, waste, labour…)
  is its own phase. Today the page and the prompt both say no progress has been measured.
- The 22 legacy `kind='goal'` memories are **not** converted into goals (forward-only, no backfill).
- Existing memories are **not** back-filled with embeddings (forward-only).
- Supabase-js passing a `'[…]'` string to the vector parameter is the documented PostgREST path but was
  not exercised from code here (no service key in this environment); the SQL side is proven live.
- Typing "forget this" as a chat message is not intercepted — the explicit menu action is the control.

## Final gates (final tree = branch head)
tsc 0 (5.6 GB heap) · vitest 536 files / 4642 tests green · eslint 0 on changed files · eval:ask 45/45
pass^5 · canon-rail-guard pass · one-exit guard pass · provenance guard pass (22 call sites).
**`npm run build`: NOT verified** — `Next.js build worker exited with code: null and signal: SIGKILL`,
`BUILD_EXIT=1`, sandbox memory (the build script itself sets a 6 GB heap on an 8 GB shared box). Not a
compile error, but not a pass either: it must be run before push.

## Discovered — for later sprints
- `aria_ai_calls` now has `cost_usd_micros` and `cost_tag` columns (pack 11 appears applied) — nothing
  in this sprint writes them.
- `embedText` logs without checking its insert error (RULE 7) — left as found (outside this domain's need).
- `/api/aria/memory` still uses its own `getBid` resolver for GET/POST/DELETE (grandfathered); the new
  PATCH and every new route here use `withBusinessContext`.
- Goal progress from the ledger (metric → canonical query) is the natural next phase.

## Merge of `main` (a9b0432, BRAIN-1+3) into `parity-feat-1`
Three conflicts, all resolved by keeping BOTH sides (both sprints add options to the same spine):
- `ask/route.ts` — imports and options: `stampAnswer` (this sprint) and `persistEvidence` (BRAIN-3) both
  passed to `runTurn`.
- `pipeline/run-turn.ts` — both option declarations; in the body, BRAIN-3's evidence hand-off now runs
  **before** this sprint's answer stamp, because the stamp's path returns early — the other order would
  have silently skipped the evidence ledger on every stamped (i.e. every stored) answer.
- `strategies/main.ts` — meaning-recall merge, then BRAIN-3's ledger record of the context figures.

**Gates on the merged tree:** tsc 0 · vitest **540 files / 4708 tests green** (single worker; two
earlier multi-worker runs each had different tests time out at 5 s under machine load — 3, then 1 —
all in files this branch does not touch, all passing alone and on `main`) · eval:ask **52/52 pass^5**
(BRAIN-3 added 7 tasks) · eslint 0 · one-exit + provenance guards pass · canon rail run after commit.
`npm run build` still not verified here (sandbox memory — see Final gates).
