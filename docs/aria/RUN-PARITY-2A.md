# RUN-PARITY-2A — trust controls in chat (default Ask surface)

Branch `parity-2a` (worktree `/home/claude/wt/parity-2a`), from `origin/main` @ `ea766c4`.
Run autonomously. **Not pushed** — the coordinator merges and pushes (RULE 21's one push).
`npm run build` was **not run** in this environment (it OOMs on the shared 8 GB box); the gates
used per phase are `tsc --noEmit` (6 GB heap), the full `vitest run`, eslint on changed files and
`canon-rail-guard --working-tree`.

## SUMMARY (top — for someone who has been away all day)

**5 phases done, 0 parked, 5 commits on `parity-2a`, nothing pushed, no DDL.**

| # | phase | commit |
|---|---|---|
| 1 | Charts + follow-up chips stored with each answer; reopened threads show them (both surfaces) | b3238c0 |
| 2 | Approve / Edit / Reject cards for staged actions on the default surface (decision #12) | 0239ea8 |
| 3 | "Ask again" on any answer, every version kept, ‹ 1/2 › switcher (survives reopen) | 3329cb0 |
| 4 | Talk style: Short / Normal / Detailed, per device | a988ca4 |
| 5 | Quick / Think it through (opens the existing council + thinking path) | (this commit) |

**The three things to know.**
1. **Two security/money findings need a human (not changed — authorisation/money → PARK):** the
   `/api/aria/ask/action` cancel write has no `business_id` filter; and "propose-only" (price and
   roster changes) is enforced only by the UI — the server's confirm path does not check it.
2. **Regenerate/edit only supersede on the main lane.** The other ~20 `upsertConversation` call sites
   ignore `branchIntent`, so "Ask again" on a council/general/inventory answer appends instead. The
   screen is right; a reopened thread is not. Next pipeline sprint.
3. **Think costs money.** Estimated +$0.13/biz/day at 2 Think turns a day (AI $1.0557 → $1.1857
   modelled); Quick is unchanged. Nothing here was exercised in a browser — no session in this
   environment; every phase is proven by running its functions, not by a render.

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

---

## PHASE 2 — approve / edit / reject cards on the default surface (decision #12, added mid-run)

Added by the coordinator after the founder approved decision #12. Phase numbering after this:
brief P2 (regenerate + switcher) → **Phase 3**, brief P3 (talk style) → **Phase 4**, brief P4
(Quick / Think) → **Phase 5**.

**Premise checked.** The default surface DROPPED `result.action` entirely: `ask()` never read it,
so a staged action (planner lane, `action: { action: 'fork', planned, propose_only }`) reached the
owner as "Choose how to proceed:" with nothing to choose. `ProposalCard.tsx` exists in the folder
but is rendered nowhere (0 importers) and posts to `/api/aria/ask/action intent=confirm` — NOT the
path classic uses — and its Edit/Not-now only dismiss locally. It was not reused; left untouched.

**The path classic uses, and therefore this phase uses** (the coordinator's instruction):
approve → `POST /api/aria/ask {message:'confirm'}` (pending-action lane → executeAction →
settleConfirmedAction, all server gates unchanged); reject → `POST /api/aria/ask/action
{intent:'cancel'}` (clears `pending_action`). NB: this in-chat flow stages on
`aria_conversations.pending_action`, not `aria_autopilot_actions` — no status is written by the
client, so the CHECK on `aria_autopilot_actions.status` is not reachable from this phase.

**Changes.**
- `src/lib/aria/action-approval.ts` (new, pure): `proposalFrom`, `actionDecisionRequest`,
  `actionMoneyLines` (dollar figures ONLY from the payload; % stays %; an unpriced invoice line makes
  the total "Not known", never smaller; no figure → no line, never $0.00).
- `src/components/ask-aria-ax/ActionApprovalCard.tsx` (new): contract `.prop` classes; Approve /
  Edit / Reject; propose-only (price, roster) shows **Save as plan** and no Approve — classic's rule.
- `AskAriaTransition.tsx`: reads `result.action`; only the newest card keeps buttons (older →
  "Replaced"); `ask()` gains optional `shownAs` so Approve's bubble reads "Yes, go ahead." while the
  lane receives `confirm`; a failed cancel keeps the buttons and says it has NOT run.
- `ask-aria-transition.css`: 2 appended rules.

**Sibling sweep.** Clients of `/api/aria/ask`: 4 (default, classic, `AriaFloatingPanel`,
`pos/ask/page.tsx`). Classic handles actions (8 refs); **AriaFloatingPanel: 0, POS Ask: 0** — both
still drop staged actions. Out of the declared surface; listed, not taken.

**Mutation check.** Mapped `reject` to the approve request → `action-approval.test.ts` **1 red**
("A REJECT NEVER EXECUTES"). Restored; green.

**Gates.** tsc 0 · vitest 384 files / 3174 green · eslint 0 on changed files · canon rail pass ·
build not run · hook not run.

**NOT done.** No browser render (no session). Card is not re-offered on a reopened thread (the
server pending action may be gone — a button for it would be a fake control). No component test
(repo has no React testing library; vitest is `node`, `*.test.ts` only).

**Discovered — security, needs a human (authorisation → PARK).**
- `src/app/api/aria/ask/action/route.ts` `intent === 'cancel'`: `.update({pending_action:null…})
  .eq('id', conversationId)` has **no `.eq('business_id', bid)`** and does not check the error.
  It runs on the caller's RLS client (`supabase`, not admin), so RLS should contain it — but RULE 7
  wants the scope in the query. Not changed (authorisation).
- `propose_only` is checked **only in the client**: the pending-action lane hands a staged
  `bulk_price_update` / `create_roster` to `executeAction` on any confirmation word, with no
  propose-only test. The executor has its own gates (`DESTRUCTIVE_ACTION_TYPES`, the mass-confirm
  re-stage) — whether they stop a typed "yes" on a small price change was **not traced** here.
  Needs a look; not changed (money + authorisation).

---

## PHASE 3 — regenerate ANY answer, keep both, ‹ 1/2 › switcher (brief P2, default surface)

**Changes.**
- `src/lib/aria/answer-versions.ts` (new, pure): `planRegenerate` (last answer → server
  `regenerate` branch; earlier answer → server `edit` branch at its own question, the same
  supersede-never-delete path edits use), `visibleTurns`, `versionPosition`.
- `AskAriaTransition.tsx`: "Ask again" on every answer directly preceded by a question (system
  notes like "Action cancelled." have none, so they get no button); the old answer — and, for a
  mid-thread regenerate, the turns that followed it — are kept on the new answer as `alts`;
  ‹ k/n › switcher in the action row; an older version renders read-only with a "You're reading an
  earlier answer… Back to latest" note; asking anything snaps back to latest first, so the screen
  always matches the server's live thread. Replaces the last-turn-only `regenerate()` (S1 P2) with
  identical server behaviour for the last answer.
- **Display bug fixed in passing:** S1's `regenerate()` kept the question (`slice(0, lastUser + 1)`)
  and `ask()` appended it again — every "Ask again" showed the question twice.
- `src/lib/aria/conversation-branch.ts`: `earlierVersions` / `renderPathWithVersions` — READ the
  superseded rows already kept, following `superseded_by`; only regenerations count (a superseded
  question with different text is an edit, not a version). Its "DELIBERATELY NOT BUILT: branch UI"
  header is struck through with the reason, not deleted.
- `src/app/api/aria/ask/history/route.ts`: `renderPath` → `renderPathWithVersions` — **additive**
  `earlier_versions` on regenerated answers; same messages, order and paging. Consumers (default,
  classic, POS Ask, ThreadsPanel, thread-session) all ignore unknown keys — additive passes the
  cached-PWA consumer test.
- `openThread` rebuilds `alts` from `earlier_versions`, so the switcher survives a reopen.

**Tests rewritten (standing table: assert the new behaviour, say why, never delete):**
`conversation-branch.test.ts` ×2 (regenerate regex → planRegenerate; "no branch-navigation UI,
deliberately" → "the switcher exists", with the reversal recorded in the test), `copy-markdown`
(`copyAnswer(i` → `copyAnswer(ci`), `thread-refresh` (window 200 → 360 chars after openThread's type
grew), `thread-store` (`renderPath(` → `renderPathWithVersions(`).

**Sibling sweep.** Regenerate implementations: default (done), classic (`classic/page.tsx`
last-only, untouched — default surface only per brief), POS Ask (none). `renderPath(` callers: 2
(history → changed; search → unchanged, it needs no versions).

**Mutation checks.** (1) keep the question in `keep` (the old bug) → answer-versions **2 red**;
(2) drop the tail → **1 red**; (3) remove the "different question = edit" guard → conversation-versions
**1 red**. All restored; green.

**Gates.** tsc 0 (run after the code changes; the four test edits afterwards change string literals
only) · vitest 386 / 3185 green · eslint 0 · canon rail pass · build not run · hook not run.

**NOT done / limits, honestly.**
- Server-side, only `main.ts` passes `branchIntent` to `upsertConversation` (found in P1). For
  answers from any other lane (council, general, inventory, action planner…), "Ask again" APPENDS
  a new question+answer in the stored thread instead of superseding. On screen it is correct; on a
  reopen that thread will show the question twice and no switcher. Fix = pass `branchIntent` in the
  other 20 call sites (pipeline domain, wide diff) — next sprint.
- Live prod check: **0** superseded messages exist today, so the reopen path has never had data.
- Choosing an older version does not make it the live branch (Claude does this); the note says new
  questions continue from the latest. Making a branch live needs a new server branch op — scoped out.
- No browser render (no session).

---

## PHASE 4 — talk style: Short / Normal / Detailed, per user per device (brief P3)

**Changes.**
- `src/lib/aria/talk-style.ts` (new): `parseTalkStyle` (unknown/absent → `normal`), `talkStyleFact`
  (ONE fact line, RULE 19 — states what the owner chose and why; says the grounding/safety rules
  above still apply; **Normal returns `''`, so the prompt is byte-identical to before**),
  `readTalkStyle` / `writeTalkStyle` (localStorage `aria.talkStyle.v1`, try/catch both ways).
- Route: `talk_style` accepted on JSON and multipart, normalised by `parseTalkStyle` (an odd value is
  Normal, never a refused turn) → `ParsedTurn.talkStyle` / `TurnInput.talkStyle` (optional).
- `attach-accept.ts buildAskRequest`: a file turn carries `talk_style` too.
- Lanes: `main.ts` (appended after every grounding block and the data-lookup brevity override, so it
  shapes length and never outranks a rule), `general.ts` (system prompt), `answer-council.ts`
  (council context).
- `AskAriaTransition.tsx`: a three-way "How Aria talks to you" segmented control in the composer row
  (`aria-pressed`), restored after mount; sent on every question. CSS: `.ax-seg` (4 rules).

**Cost (RULE 11).** No new call, no model change. `npx tsx scripts/ai-cost-model.ts` baseline:
**AI $1.0557/biz/day as-is**. Delta: ≤ ~100 input tokens per answered turn when Short/Detailed is
on — ≈ 5.47 Sonnet calls × 100 × $3/MTok + 4.73 Haiku × 100 × $1/MTok ≈ **+$0.002/biz/day** at most;
Normal = +$0. Output tokens under Detailed may rise — **unknown**, bounded by each call's existing
`maxTokens` (not raised). No `ai-cost-model.json` entry changed: no new job.

**Sibling sweep.** Answer-writing lanes that call a model: 4 (`main`, `general`, `answer-council`,
`pending-action` post-execution council). 3 carry the fact; **`pending-action`'s post-action summary
does not** (a confirmation receipt, not an answer to a question). `multi-domain` and `deliverable`
call models through their own libraries — not carried; listed.

**Test rewritten.** `ask/routing.test.ts` — the `model: 'haiku', systemPrompt: generalSystemPrompt`
regex now allows a comment line between (the assertion — haiku hardcoded — is unchanged).

**Mutation check.** Removed `+ talkStyleFact(input.talkStyle)` from `general.ts` →
`talk-style.test.ts` **1 red** (the lane is RUN against a mocked gateway; the test reads the
`systemPrompt` actually sent).

**Gates.** tsc 0 · vitest 387 files green · eslint 0 errors · canon rail pass · build not run ·
hook not run.

**NOT done.** Classic does not send `talk_style` (default surface only); POS Ask neither. Not
measured against real answers — whether Short/Detailed produce visibly different lengths needs
`npm run check:live` or a human with a session.

---

## PHASE 5 — "Quick / Think it through" (brief P4; report rows B1, B2, B5)

**What exists, measured, and what Think opens.** No new model id (RULE 8), no new lane:
- `decide()`'s council gate (run-turn.ts) took only strategic/analytical questions. Think also
  offers it any `intent.type === 'question'` that is not a data lookup or a keep-it-brief question
  (reason string `depth=think` in the turn record).
- `main.ts` routes Haiku by default; Think lifts Haiku → **Sonnet** (`modelForDepth`) **unless the
  monthly Sonnet budget is exhausted** (the existing hard cap still wins) and turns on the EXISTING
  extended-thinking path (same 4,000 budget, `thinkingForDepth`) and the existing reasoning protocol.
  Opus stays escalation-only. Quick returns every value unchanged.
- Report B1 suggests Opus 5.5 under a monthly cap — **not done**: no new model ids per the brief, and
  the cap is BRAIN-4's (D3) to build.

**Changes.** `src/lib/aria/answer-depth.ts` (new: `parseAnswerDepth` unknown→quick, `modelForDepth`,
`thinkingForDepth`, localStorage `aria.answerDepth.v1`); route `depth` (JSON + multipart) →
`ParsedTurn.depth`/`TurnInput.depth`; `attach-accept` carries it on a file turn; `run-turn.ts` council
gate; `main.ts` model + thinking; `AskAriaTransition.tsx` "Quick | Think it through" switch (no model
names, `aria-pressed`, per device, sent with every question).

**Cost (RULE 11).** New `estimatedComponents` entry `parity2a_think_mode` in
`scripts/ai-cost-model.json` (low $0 / mid $0.13 / high $0.33 per biz/day; basis written in the
entry: ≈ $0.04–0.07 extra per Think turn from the file's own measured council and chat shapes,
thinking ≤ $0.06/turn at the 4,000 ceiling; mid assumes 2 Think turns/day). `ai-cost-model.ts`:
**AI as-is $1.0557 → $1.1857 /biz/day** (mid). Quick = $0 change. Estimate, not measurement.

**Sibling sweep.** Places that pick a model or a deeper lane for an Ask turn: `decide()` council gate
(changed), `main.ts` router (changed), `general.ts` (hardcoded haiku — not changed: a non-business
chat question; Think does not need four advisors for a joke), `multi-domain` / `deliverable` (own
libraries — not changed, listed). Classic and POS Ask do not send `depth` — default surface only.

**Mutation checks.** (1) removed `|| thinkCouncil` from the gate → run-turn **1 red**; (2) let Think
ignore the exhausted Sonnet budget → answer-depth **1 red**. Both restored.

**Gates.** tsc 0 · vitest 388 files / 3199 tests green · eslint 0 errors · canon rail pass · build
not run · hook not run.

**NOT done.** Report B3 ("How I worked it out" — tables read, checks run, verifier result) is not in
this brief and not built; the council's existing stage labels still show while it works. No live
measurement of Think vs Quick latency or quality (needs a session + `npm run check:live`).
