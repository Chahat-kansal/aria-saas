# RUN — GAPS-1 (23 Dec 2026)

Input: FEATURE-RECOUNT.md. Goal: turn its PARTIAL and MISSING rows into WORKS. Branch `gaps-1`, not pushed.

SUMMARY_PLACEHOLDER

## Groups

### 1 + 2 — the owner app has a door; Ask's menus open on a phone
- `/owner?to=<tab>` finds the venue, so menus, chat replies and Autopilot can link to it. Links: side menu (phone and desktop), Ask's ＋ sheet, Autopilot "Rules & alerts", "Jobs → Standing" in chat replies. The owner app now links back to the dashboard.
- Export and Voice open as a bottom sheet outside the scrolling header (B8). Added Word export (A17).
- Found while rendering: the whole Ask page could slide up and left when something inside took focus (`overflow:hidden` still scrolls; now `clip`); the mic was white on white; the skills panel used dark-theme inks on a white card; the 👎 panel opened behind the composer.
- The ＋ sheet is grouped: This answer / This chat / Get something done / Go to. Nothing was added to the composer.
- Proof: Chromium at 375, 412 and 1280 with the real component and stylesheet; every item in the Export and Voice sheets hit-tested.
- Mutation: Voice taken back out of AskSheet → 1 red.

### 3 — voice
- A key that is set but refused is taken out of routing (free "who am I" request, 10-minute memory, no audio, value never logged). A server failure is remembered for an hour on the device.
- If the first sentence is still lost, Aria says so and listens again at once. Audio that is blocked, empty, slow or unplayable falls to the device voice.
- Mutation: refused key kept in routing → 2 red; device memory removed → 1 red.
- Not tested on a physical phone or against a live provider.

### 4 — email and SMS from chat
- Existing gate used: `pending_action` + `executeAction` (kill switch, "never" rules, audit log) + the existing Resend and ClickSend senders. A drafted message becomes a card with the exact recipient and words. Only its Send tap sends; the tap carries a fingerprint of those words. A typed or spoken "yes" is refused. The draft is claimed before sending, so a double tap sends one.
- Mutation: fingerprint check removed → first survived (the executor's own check caught it), test strengthened, then 1 red; executor check removed → 1 red; claim removed → 4 red.
- Not exercised against Resend or ClickSend (no real messages).
