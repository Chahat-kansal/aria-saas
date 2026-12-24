# RUN — FEAT-186 (24 Dec 2026)

Branch `feat-138`, from `e88a7eab`. Goal: every row of the 138 + 48 to WORKS, NEEDS-KEY or a stated reason. First half. Not pushed.
Table of every row: `/home/claude/reports/FEATURE-RECOUNT-2.md`.

## Summary

**Totals now:** Claude list 120 works, 8 need a key, 5 partial, 4 wait for a decision, 1 does not apply. Other-AI list 38 works, 3 need a key, 7 wait for a decision. (23 Dec: 77 and 28.)

**The three things to know**
1. Three database changes that waited for a yes are no longer needed (`ddl-pack` 14_parity10, 16_gaps1, 17). Tool permissions, the bank-detail check and chat switches keep their data in a table that already exists.
2. Asking "what did we decide about…" never worked in practice: no chat has been summarised since 23 Dec, because most chats are one question long. Aria now also searches the chats as they were written.
3. Two buttons owners press led nowhere and now work: Edit on a till customer, and opening a finished job on the phone. A test now checks every written link.

**Not done here:** E6 (free code over the business's own records), M6 (app screens in other languages). Both are next. N3, P6, P8 have a stated reason.

## Group 1: settings that save
- **I3, #2** Tool permissions save. One document per business through the shared compare-and-swap writer. Send and price tools still cannot be set to run freely, on write or on read.
- **#20** The last bank details seen on each supplier's bills are kept (keyed fingerprints and three digits), so a changed account is caught. Was "cannot compare". The owner's own session can reach that row, which the separate table would have prevented; the key stays on the server.
- **A15** Memory off for one chat: nothing recalled, nothing kept, in the turn and by the nightly job. If the marks cannot be read, nothing is kept.
- **A18** Up to five tags a chat, with filters in the chat list.
- **P5** The owner's own daily AI limit (US$0.10 to $50) on AI usage. Counted from tokens since the venue's midnight: the existing daily total adds whole cents, and a Haiku 5.5 question costs about half of one.
- **B3** "How I worked it out" is stored with the answer.
- Found and fixed: with memory paused, the last week's chat summaries still reached the advisers.

## Group 2: you and shops like yours (#38)
- `/dashboard/compare`, a menu link and a tool Aria can use: cost of goods, wages and rent as a share of sales, beside the ATO's 2023-24 benchmarks for nine kinds of shop, in the right turnover band. The gap is shown in dollars a month.
- Unknown stays unknown, with the one place to add it: under 70% of sales costed, over 10% of hours with no rate, no rent on file, under 28 days of trading.
- No other customer's data is used, so the reason this was parked does not apply. ATO pages read 24 Dec 2026.

## Group 3: finish the rest
- **H5** Searching old chats (see above). Never a private chat, one with memory off, or a deleted one. No AI call.
- **Memory after an answer** was started and not waited for. The log shows the extractor "timed out after 30000ms" 3 times in 12, which fits a function paused once its answer had gone. Now held open with `waitUntil`.
- **N4** Agreed interviews and accepted paid trials go to the phone's calendar. Owner and managers only: the phone route itself accepts any till login, so this part checks the role.
- **K9, N7** Every step of a running job can be opened; stop and change also work in the owner app. A standing job's switch moves only when the save worked.
- **#32, C7, C8, C13** Two pages nothing linked to are now in Ask's ＋ sheet.
- **Dead links** Owner app finished job → `/dashboard/reports/<id>`; till customer Edit (two buttons); product page → outlets; import finished → inventory. Till customer Delete called an address that does not answer DELETE and said nothing; it now uses the existing soft delete.

## AI cost
No new or changed model call: +$0.0000/business/day. One tool definition is added to Ask (about 110 tokens, $0.00001 a question).

**Worth knowing:** the two files Aria made on 23 and 24 Dec with the any-file maker cost US$0.29 and US$0.90 each (production log). The estimate assumed about 18 cents.

## Mutations (each reverted; all red)
Memory gate ignores the mark · settings ignore the turn · summaries ignore a pause · owner limit not checked · mode ceiling not applied on read · bank details filed under the wrong supplier · another business's chat can be marked · uncosted items counted · GST left in · band edge · work not stored · memory-off chat quoted · private chat quoted · old chats searched for every question · UTC date · calendar open to a cashier · unagreed trial shown · dead link back · phone saved as typed.

## Decisions taken
- Schema: used `agent_settings` documents instead of waiting for DDL, as nine other features do. The SQL files are kept and marked not needed.
- Invoice PDFs (P8), keep-periods (P6): left alone. Both change what customers hold or delete data.

## Group 4: found by running the suite on the 25th
- A background job's figure check took the parts of dates as figures it had read, so on the 25th an invented $25.00 was kept. A date now proves only itself. The test that caught it passes on every other day of the month.
- The compare page's sales total comes from the canonical revenue helper (the canon rail flagged the first version once it was committed).
- Job strip: the name has its own line and the buttons sit together under it (Stop used to drop to a line of its own).

## Gates (25 Dec, real exit codes)
- Full `tsc --noEmit`: 0 on `8e650f7d`; the four files changed after it were checked again on their own: 0. `vitest run`: 7,836 of 7,837 on the first full run; the one red is Group 4, fixed and green with its neighbours. `eval:ask`: 0, 488/508 (floor 488).
- ESLint on changed files: 0. Canon rail against `e88a7eab`: pass.
- Browser at 384px with made-up data: tool settings, daily limit, compare, chat memory and tags, owner jobs, customer edit. All pass, none scrolls sideways. Script: `scripts/phone-pass/feat186-flow.mjs`.
- Not run: `npm run build`, `check:live`, the smoke suite, the pre-push hook. No live model, no real message, no production write. The interview card was tested in code, not in a browser.
