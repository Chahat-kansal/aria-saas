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
