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
