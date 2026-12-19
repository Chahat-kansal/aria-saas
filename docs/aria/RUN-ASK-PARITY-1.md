# RUN-ASK-PARITY-1 — the default Ask Aria surface uses what the route already returns

Founder, 20 Dec 2026: "add every single feature in Aria that Claude has — don't miss a single thing."
This sprint is the first slice: PORT the classic page's capabilities onto the default surface
(`/dashboard/ask-aria` → `AskAriaTransition.tsx`), reusing the classic page's components and helpers.
Commits are LOCAL only (not pushed) — per the dispatching instruction.

## Summary (updated as phases land)

| phase | state | commit |
|---|---|---|

## NOT-SCOPE, recorded
- Approve/reject buttons for proposed actions (`action` payload) — founder gating decision #12 is
  still open. The default surface still does not render `action`; classic remains its only home.
- No DDL.

---

## PHASE 1 — deliverables + downloads

**Changes.**
- `src/lib/aria/turn-outputs.ts` (new, tested): sentinel extract/strip, `normaliseDownloads`,
  `isImageDownload`, `normaliseDeliverable`, and the classic page's `loadConversation` recovery +
  cleanup MOVED here (`recoverStoredDownloads`, `cleanStoredAssistantContent`) — classic now calls them.
- `src/components/aria/DeliverableToolbar.tsx` (new): MOVED from classic/page.tsx, byte-for-byte
  behaviour (chart/summary, PDF, email, Save to Files, schedule @ 6pm). `tone` prop; dark = classic's exact palette.
- `src/components/aria/TurnDownloads.tsx` (new): MOVED from classic's inline downloads list. Images
  now also include webp/gif (upgrade).
- `AskAriaTransition.tsx`: a live turn keeps `downloads` + `deliverable`; a reopened thread keeps its
  stored downloads (incl. storage image links), and its `[DELIVERABLE:<id>]` is fetched by id and
  rendered through the same toolbar.
- `/api/aria/deliverables?id=` (additive): one deliverable, scoped to the caller's business; 404 for
  another business's id. List behaviour without `?id=` unchanged. Consumers: in-repo only (classic,
  MadeForYouRoom, the surface) — proceeds under the RULE 20 consumer test.
- Thread message types widened with `downloads?: unknown` (ThreadsPanel, thread-session) — the
  history route already returned the field.

**Tests rewritten (old behaviour → new location), with the reason written in each file:**
`schedule-6pm.test.ts`, `swap.test.ts`, `s9-gate.test.ts` asserted `SaveToFilesButton` /
`intelligence/schedules` / `send_at_hour: 18` as literals in classic/page.tsx. They moved into the
shared toolbar; the tests now assert classic imports it and the toolbar carries them.

**Sweep.** `[DELIVERABLE:` strip regex: 3 remaining in classic `send()` (live path; it renders
`data.deliverable`, so nothing is lost) — left as-is. `pos/ask` renders downloads its own way (separate surface, not in domain) — listed.

**Mutation.** (a) removed `downloads: normaliseDownloads(result?.downloads)` from the surface →
ask-parity.test 1 red. (b) broke the sentinel regex → turn-outputs.test 1 red. Both restored.

**Discovered (changes a later sprint).** The route does NOT persist `blocks` or `followups` on the
stored assistant message (`upsertConversation` writes content, downloads, incomplete, provenance
only). A reopened thread therefore cannot show its charts or follow-up chips on EITHER surface —
the client has nothing to restore. Fix is server-side (extend the stored message; JSONB, no DDL),
in the pipeline domain, not this sprint's.

**NOT verified:** rendered in a browser — no session in this environment.

---

## PHASE 2 — BlockRenderer parity (delegation, not a third copy)

**Changes.**
- `src/lib/aria/block-delegation.ts` (new): explicit lists — 24 types the dashboard renderer draws,
  9 it delegates (`styled_chart, spreadsheet, menu_list, recommendation_card, action_card, slides,
  infographic, task_plan, proposal_card`). Unknown types are NOT delegated, so they keep the quiet
  text fallback rather than the aria renderer's red "Unsupported block" chip.
- `components/dashboard/BlockRenderer.tsx`: optional `theme` prop (default `'dark'` — unchanged for the
  briefing card and classic); before the text fallback, delegated types render through
  `components/aria/BlockRenderer` (lazy via next/dynamic, so recharts loads only when one appears).
  This also upgrades classic and the briefing card: those 9 types were plain text there too.
- `AskAriaTransition.tsx`: passes `theme="light"`.
- `ask-aria-transition.css`: `.ax-surface .aria-blk-delegate.light` pins the aria renderer's token
  vars to this surface's ink (no white-on-white).

**Count correction.** The brief said 25/35. Measured: AskBlock has 33 types (`bar` is a chart
sub-type, not a block); the dashboard renderer drew 24; the aria renderer 33 (+ `aria_share` is a
postMessage event, not a block). 24 + 9 delegated = 33/33.

**Drift guard.** `block-delegation.test.ts` parses ask-types.ts and both renderers: every AskBlock
type must be native or delegated, the native list must be what the dashboard file handles, and the
aria file must handle every delegated type.

**Mutation — a check that failed to fail (the finding).** First version of the wiring assertion only
located `delegatesToAriaRenderer(block.type)` in the source; short-circuiting the guard to
`if (false && …)` left it GREEN. Strengthened to pin the bare guard + the `<AriaBlockRenderer
blocks={[block]} …>` return; the same mutation now goes red (1 test). Second mutation (drop
`proposal_card` from the delegated list) → coverage test red. Both restored.

**NOT verified:** visual check of the 9 delegated blocks on the light surface — no browser session.
The aria renderer has hard-coded dark colours in a few places (e.g. slide nav buttons on the
slide's own dark background) which are self-contained; any others will need an eye in a browser.

---

## PHASE 3 — attachments parity (attach · paste · drag-and-drop)

**Changes.**
- `src/lib/aria/attach-accept.ts` (new, tested): classic's accept string, the 5-file cap the route
  enforces (`files.slice(0, 5)`), `isAttachable`, `mergeAttachments` (rejections REPORTED, never
  silently dropped), classic's chip icon + user-bubble wording, and `buildAskRequest` — multipart
  (`message`, `conversation_id`, `files`) with files, the JSON body exactly as before without.
- `useAriaStream.ts`: `send(body, onDone?, files?)`; Retry resends the files too.
- `AskAriaTransition.tsx`: 📎 now attaches up to 5 images/PDF/xlsx/xls/csv/txt/md/json to the NEXT
  question (chips, removable); paste of files into either composer; drop anywhere on the surface
  (file drags only — text drags untouched). Regenerate/edit never pick up attachments.
  **The old 📎 receipt/invoice reader is kept (RULE 0)** as its own 🧾 button — same route, same summary.
- classic/page.tsx: reads the same `ATTACH_ACCEPT` and `attachmentIcon` (was inline) — no behaviour change.
- CSS: chips, the not-attached note, and a drop overlay.

**Test rewritten:** `chat-errors.test.ts` asserted `return send(body, onDone)`; Retry now passes
`lastFilesRef.current` too (reason written in the test).

**Mutation.** (a) hook sends `JSON.stringify(body)` instead of `req.body` → ask-parity 1 red.
(b) removed the 5-file cap → attach-accept 1 red. Both restored.

**Not verified:** a real multipart turn end-to-end (needs a session + model credit). The route's
multipart branch ignores `regenerate`/`edit_live_index`/`notice_ref` — irrelevant here because a
files turn is always a plain append, recorded so nobody wires those together later by accident.

---

## PHASE 4 — thumbs up/down per answer — **PARKED (schema)**

**Preflight (live DB, project nxfzippunqvqsvkmwtjv, 20 Dec 2026):** no table matching `%feedback%`
exists in `public`. No `/api/aria/ask/feedback` route exists. `/api/aria/action-feedback` rates
`aria_autopilot_actions` rows (actions, not answers) and is the wrong target. MEGA-SPRINT-INDEX
marks M1 (incl. feedback) ✅ — that is a **report overstating what exists** (failure pattern #3).

Considered and rejected without a table: writing a `feedback` key into the
`aria_conversations.messages` JSONB. Possible without DDL, but it makes ratings unqueryable across
threads (the whole point of collecting them) and races `upsertConversation`'s read-modify-write of
the same array.

**DDL for the founder to approve (Claude-in-chat applies via MCP; then the code phase is small):**
```sql
create table public.aria_message_feedback (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.aria_conversations(id) on delete cascade,
  -- the stored assistant message's `ts` (turn-persistence writes one on every message); stable
  -- across supersede, unlike an array index
  message_ts      timestamptz not null,
  rating          text not null check (rating in ('up', 'down')),
  reason          text check (reason is null or char_length(reason) <= 500),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (conversation_id, message_ts, user_id)
);
create index aria_message_feedback_business_created_idx
  on public.aria_message_feedback (business_id, created_at desc);
alter table public.aria_message_feedback enable row level security;
create policy aria_message_feedback_owner_select on public.aria_message_feedback
  for select using (exists (select 1 from public.businesses b where b.id = business_id and b.user_id = auth.uid()));
-- writes go through the route with supabaseAdmin after an ownership check (RULE 7), so no insert policy.
```
**Code once applied:** `POST /api/aria/ask/feedback {conversation_id, message_ts?, rating, reason?}`
(server resolves the latest assistant `ts` when the live client has none — the route does not return
`ts` today), upsert on the unique key, error checked; 👍/👎 under each settled answer next to Copy.
Feed `down` ratings into aria_ai_calls.learning_signal per the Intelligence Rule.

---

## PHASE 5 — read-aloud mute

**Changes.** `src/lib/aria/avatar-mute.ts` (new, tested): per-device localStorage
(`aria.avatar.muted`), every access try/catch; `avatarSpeechText(settled, muted, silenced)` — muted
speaks nothing, and **unmuting never replays a reply that arrived while muted**.
`AskAriaTransition.tsx`: 🔊/🔇 toggle in the conversation header (`aria-pressed`); muting also calls
`stopAriaSpeech()` (lazy import) so a sentence already playing stops. Avatar receives `avatarText`.

**Test rewritten:** `ax-1.test.ts` pinned `replyText={settledReply}`; now pins `replyText={avatarText}`
AND that `avatarText` derives from `settledReply` — the original intent (never the token stream) is
kept; its mutation probe updated to the new string.

**Mutation.** (a) avatar fed `settledReply` directly (mute bypassed) → ask-parity 1 red. (b) removed
the no-replay guard → avatar-mute 1 red. Both restored.

**Not verified:** audio actually stops in a browser (needs a session with HeadTTS/Kokoro loaded).
The toggle lives in the WORKING header; the welcome state has no reply to speak.
