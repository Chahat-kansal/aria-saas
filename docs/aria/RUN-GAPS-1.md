# RUN — GAPS-1 (23 Dec 2026)

Input: FEATURE-RECOUNT.md. Goal: turn its PARTIAL and MISSING rows into WORKS. Branch `gaps-1`, not pushed.

## Summary

**Done:** 12 groups, 10 commits on `gaps-1`: `4f3449c7` voice, `6f51a0e6` message drafts, `24f4cf80` owner app and Ask sheets, `95d7cfd7` goal files and this page, `f396d9ed` live spreadsheets, `a8341249` memory, `c98e8f8c` one approvals list, `65ddcb3b` background jobs, `9a5b46ce` bill checks, `0fd88d44` the remaining rows.

**Parked:** see "Parked, and why" at the end.

**The three things to know**
1. This is proved by code, unit tests and page renders with sample data. Nobody has used it signed in, and no real email, SMS, voice or model call was made.
2. Some of it is off until switched on: supplier bank-detail checks need `ddl-pack/16` and a server key; natural voice needs a working provider key (the device's own voice is used until then); email and SMS need their keys.
3. An email or SMS goes only when the owner taps Send on that exact recipient and wording. Typing "yes" does not send it.

**Correction:** commits `65ddcb3b` and `9a5b46ce` on their own have one red unit test (`research-wiring.test.ts` looked for an old call name). `0fd88d44` fixes it.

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

### 5 — a goal's files read in its chats
- Names of all files plus the passages that match the question, picked in code, at most 8,000 characters. Pictures are named as not read. A failed or slow read (7 s) is stated in the prompt.
- Mutation: the join into the goal prompt removed → **survived first**, so a wiring test was added, then 1 red; ranking removed → 1 red.

### 6 — ask about this, on any page
- Record pages mapped: staff, products, till customers, CRM customers, sales, wholesale orders. Records opened in a panel: invoices, CRM customers, suppliers. Every other page: its name and purpose from the product map.
- The record is re-read by id and business. A CRM customer never attaches as a till customer.
- Mutation: business filter removed → 1 red.

### 7 — Word in, formulas out
- `.docx` read with the zip reader inside `xlsx` (no new package). `.doc` says what to do. An unreadable attachment used to vanish silently; now the answer says so.
- New tool `build_spreadsheet` (cash flow, roster cost, recipe cost, budget): every formula is parsed against a short list of functions, worked out in code, and saved with its result so a phone preview shows numbers. Blue = typed in, black = formula, Notes sheet = where each number came from.
- "In Excel" export: typed columns, frozen headers, filter, live SUM and stock-value formulas. Unknown stays blank.
- `src/lib/artifacts` was not touched.
- Mutation: circular check removed → 1 red; tracked-change filter removed → 1 red.
- Files were opened with exceljs, not in Excel itself.

### 8 — memory
- One summary per chat per day (the chat id goes in the existing free-text `mode` column; no schema change). Matching earlier chats reach the answer with their date and a link. Old summaries are not rebuilt.
- "Remember that…", "forget that…", "what do you remember about my business" run in code, free, before any model call. Forget acts on one clear match only.
- Memories learned in a goal carry its id and are used only there. `business-context.ts` belongs to another agent, so the filter sits in `strategies/main.ts` and `memory/recall.ts`.
- Memory page: Import (list first, save only what is ticked; lines with card, account or ID numbers are dropped), Export, and Forget everything (type FORGET; house rules stay).
- Nightly job gives up to 50 older memories a night their meaning vector, for businesses that chatted that day. Inert without the embedding key.
- Mutation: chat id out of the summary key → 1 red; goal filter off → 1 red; multi-match guard off → 1 red.

### 9 — one approvals list
- `/dashboard/approvals` ("Waiting on you" in the menu) and Ask's "Awaiting you" show both queues with Approve, Not now and Ask about it, plus a dollar total of the amounts the rows carry (a missing amount is counted as missing, not $0).
- No new approve path: taps go to `/api/owner/decisions` (role gate, money step-up) and `/api/aria/actions/<id>`. Who may approve is unchanged. Each line says what a yes does; only connected-app requests are carried out by Aria.
- Repeats of one title fold into one line. Decisions older than 14 days are counted and linked, not listed (Sip has over 1,200 pending).
- Ask's badge and headline use the same total ("Nothing needs you" used to sit beside a badge).
- Mutation: amount dropped from the fold key → 1 red.

### 10 — background jobs
- Each job is routed in code: built-in job skills (two asks → two real steps), the document maker, a sales view, or a write-up with read-only tools. The four jobs that failed in production are test cases, word for word.
- A sales view that says "not my kind of report" is written up instead of failing. Every figure in a write-up is checked against what was read; an unread figure loses its line and the owner is told.
- Real steps ("Reading your suppliers", "Checking every figure"), stop honoured between them, and plain failure messages instead of raw provider or database text.
- Goals: up to four jobs at once per goal, with the goal's instructions and files (G3).
- Mutation: skill routing off → red; read-only block off → red; figure check off → red.
- Not run against the live model.

### 11 — bills
- Scanning a supplier bill (Receipt scan, or a bill photo in Ask) now runs both checks: billed against received, and bank details against that supplier's last bill. Either raises one card in "Waiting on you". Nothing is held, paid or sent.
- Bank details are compared by keyed fingerprint and masked to three digits. They are not stored, logged or sent back to the page. (The scan used to log the first 400 characters of the reading; it now logs only its length.)
- New details stay flagged until the owner approves that exact card, which says to phone first.
- **Needs `ddl-pack/16_gaps1_supplier_payment_seen.sql`** and a server key. Until then the scan says it cannot compare the bank details. The delivery check works without it.
- Prices are compared only when the bill says they exclude GST.
- The scam check is linked from the menu, the scan result and Ask.
- Mutation: details compared with themselves → red; any approved card accepted → red; GST guard off → red.
- Fixed here: commit 10 left one research wiring test looking for the old call name.

### 12 — the remaining rows
- **C1, C10, C11, Q4** Documents open full screen on a phone and beside the chat on a computer. Tap any words, type the new ones or say what to change: it goes through the existing edit route as a new version (so it costs an edit call and takes up to a minute). Arrow keys page through. The frame cannot run scripts.
- **B3** "How I worked it out" under a live answer: what was read, repeats and time. Reopened chats do not have it.
- **F5** Research reads up to three connected apps through the broker, only read tools the owner allows without asking. No app connected → no step.
- **M5** Staff translation can be dictated and said aloud in the other language; if no voice speaks it, it says so. **M7** Dictation on void reason, kitchen instructions and order notes.
- **N1** The phone chat formats answers and shows the approve / Send card. **N6** Web search uses the venue's suburb, state and time zone from Settings (empty for all 6 businesses today).
- **#42** "Play today's minute" on the owner app's Today and on Waiting on you. Written in code ($0), read by the connected or the device's own voice.
- **#43** A question asked on three different days in five weeks becomes one welcome suggestion: a weekly job, or a small tool.
- Mutation: day count → red; connected-app filter off → red; scripts allowed in the frame → 2 red.

## Parked, and why
- **A15, A18** per-chat memory switch and chat tags: need columns, `ddl-pack/17`. Not shown until they can be saved.
- **#38** You vs cafes your size: needs real product costs and other venues' data (a founder decision).
- **P8** invoice PDFs private: links already sent to customers would change. Customer-facing.
- **P6** keep-periods: the purge deletes data and is off by env.
- **N3** a real widget needs a native app. **M6** translated screens: a project of its own. **N4** interviews: no interview store. **E6** sandbox maths needs `ARIA_SANDBOX=1`.
- **I3, #2** wait on `ddl-pack/14_parity10_tool_permissions.sql`.
- **P5, K2, K4, #8** belong to BROKEN-WRITES-1.
- No new `eval:ask` tasks were added; behaviour is covered by unit tests.

## Final gates (real exit codes)
- Full `tsc`: **did not complete, 137**. Four tries through the shared queue: two ran out of heap at 5 GB, two were killed. No type error was printed, but this is not a pass.
- Scoped `tsc` over every changed file, every file that imports one directly, and everything those import (395 root files): **0**.
- `vitest run`: **0** (646 files, 5762 tests).
- `eval:ask`: **0**, 473/492 tasks. `turn.staff_award.079` still fails, a known gap from before this branch.
- `canon-rail-guard` against `f12dbe6f`: **0**. `eslint --quiet` on changed files: **0**.
- `npm run build`, `check:live`, the smoke suite and the pre-push hook: **not run**.
