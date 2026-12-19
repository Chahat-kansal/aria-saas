# RUN-PARITY-2A — trust controls in chat (default Ask surface)

Branch `parity-2a` (worktree `/home/claude/wt/parity-2a`), from `origin/main` @ `ea766c4`.
Run autonomously. **Not pushed** — the coordinator merges and pushes (RULE 21's one push).
`npm run build` was **not run** in this environment (it OOMs on the shared 8 GB box); the gates
used per phase are `tsc --noEmit` (6 GB heap), the full `vitest run`, eslint on changed files and
`canon-rail-guard --working-tree`.

## SUMMARY (top — filled in at the end of the run)

_in progress_

---

## PHASE 1 — persist blocks + follow-ups with the stored answer, restore on reopen

**Premise checked live, not from the report.** `aria_conversations.messages` is `jsonb`
(information_schema, 20 Dec 2026). Of **920** stored assistant messages, **0** carry `blocks` and
**0** carry `followups`. No DDL needed; nothing parked.

**Changes.**
- `src/lib/aria/ask/pipeline/turn-persistence.ts` — `extrasOf`, `withTurnExtras` (pure) and
  `attachTurnExtras` (read-modify-write of the JSONB array, `business_id`-scoped on read AND write,
  never throws, logs every failure). Attaches to the last LIVE assistant message whose `ts` is at or
  after the turn started — so a turn that stored no answer can never pin its chart on the previous
  one. First write wins; blocks over 96 KB serialised are not stored (logged as `too_large`).
- `src/lib/aria/ask/pipeline/run-turn.ts` — new optional `persistExtras` on `RunTurnOptions`, awaited
  after `verify()` and before `render()`, only when the result has blocks or follow-ups. Awaited on
  purpose: the next question's `upsertConversation` is a read-modify-write of the same array.
  New `stageMs.persist_extras`.
- `src/app/api/aria/ask/route.ts` — wires `persistExtras: attachTurnExtras` (same pattern as `onRecord`).
- `src/lib/aria/stored-turn-extras.ts` (new) — ONE reader for both surfaces; drops junk shapes.
- `AskAriaTransition.tsx` `openThread` and classic `loadConversation` restore through it.

**Why the spine, not the 22 `upsertConversation` call sites:** blocks are extracted/self-healed in
main.ts *after* its upsert, and threading two more positional args through 22 sites is the refactor
`provenanceTail` exists to avoid. `TurnResult` already projects `blocks`/`followups` for every lane.

**Sibling sweep.** Thread-restore consumers of `/api/aria/ask/history?id=`: **3** — default surface
(via ThreadsPanel + `restoreThread`), classic, and **`src/app/pos/ask/page.tsx`** (POS Ask). The first
two are done; **POS Ask is not** (outside the declared surfaces — listed, not taken). Writers of
`blocks`/`followups` into `aria_conversations.messages`: 0 before, 1 now.

**Mutation checks.**
1. Removed the `persistExtras` call in `runTurn` → `run-turn.test.ts` **1 red** ("calls persistExtras … BEFORE render").
2. Removed the "`ts` older than the turn → null" guard → `persist-extras.test.ts` **1 red** ("never pins its chart on the PREVIOUS answer").
Both restored; green.

**Gates.** tsc 0 · vitest 383 files / 3166 tests green · eslint 0 errors (1 pre-existing warning in
classic, line 693, not touched) · canon rail pass · build not run (see top) · hook not run (no push).

**NOT done.** POS Ask restore (above). No backfill of the 920 historical rows (forward-only).
Not verified in a browser — no session here; the round trip is proven against a stateful DB double
(upsert → attach → read back), not against production.

**Discovered.**
- `main.ts:1320` — when a turn produces downloads, `upsertConversation` is called a SECOND time with
  the same `savedConvId` and `branchIntent`, which appends a second user+assistant pair (and on a
  regenerate, supersedes the first copy). Pre-existing; pipeline domain; not changed here.
- Only `main.ts` passes `branchIntent` to `upsertConversation`. Every other lane ignores
  `regenerate`/`edit_live_index` and APPENDS — so "Ask again" on a council/general/inventory answer
  leaves the old answer live in the stored thread. Relevant to Phase 2.
