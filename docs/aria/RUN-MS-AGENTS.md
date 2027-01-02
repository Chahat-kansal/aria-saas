# RUN-MS-AGENTS (2 Jan 2027, branch ms-agents)

M46, M45, M49, M51, M35, M194, M133, M195, M196, M148, M137, M138. No database change and no draft needed: everything new is kept in columns that were already there. No new model call: +$0.0000/business/day.

## Done
- **M46, M45 (one commit, same files).** Jobs has a link to **Agents** (`/owner/<shop>/agents`).
  - Practice run: a built-in job reads the real records and shows its real result. Every database write under it is refused in one place (`agents/job-scope.ts`), whatever the job tries. A job that needs paid AI is described instead, so a practice run is free.
  - History: what each run said, when, why it started, and what it cost.
  - Monthly limit in US dollars, checked before a run and before every model call in it. An answer already being written is finished, so it can end slightly over. If the spending cannot be read, or a price is not known, an agent with a limit does not run.
  - Versions: every change of limit, time or wording, and "Go back". Going back adds a version, it removes none. The last 20 are kept.
  - Gallery: nine agents, all free to run. Start at a time, or when something runs low, a new review comes in, or a supplier bill is read. Aria looks once an hour; what was there before hiring does not count.
  - Agents still only propose. A till-only sign-in can no longer hire, stop or change one.
- **M49.** A custom server's tool is compared with what was approved right before each use. If it differs it is not called, it is paused, and Connections shows old and new. Taking it sets it back to "Ask each time". Daily limit per tool, counted from the audit rows.
- **M51.** Calls today and in 30 days on each key, and a developer page with the last 50 calls. Names of what was sent only; no key, value or answer.
- **M35.** An old memory counts for less unless it is used for a question it is about, or the owner says it is still true. Three at most are asked about. Linked memories are shown and recalled together.
- **M194.** Customer app, "How busy you are", off at first. Last hour's completed sales against the same hour and weekday in the last eight weeks. Needs four weeks with sales and five sales at that hour, or it says nothing.
- **M148.** Labels with an end date on a customer's page. Ended, never deleted.

## Left out, and why
- **"Who is here now" (M194).** The till knows who paid, not who agreed to be seen. Showing that a named person is at a place now needs their own check-in, an end time and a way to hide from somebody. Nothing like that exists.

## Found and fixed
- The memory clean-up job would have deleted every memory under importance 6 after 30 days: it checked a use count that nothing ever raised. It was never scheduled, so nothing was lost. It now deletes nothing.
- Patterns, peak hours and the council's weekday figures used UTC + 10 for every shop: an hour early in Melbourne in summer, two hours late in Perth.
- The monthly trend counted the month we are in, so a steady shop looked like it was falling.
- The public community feed gave the exact number of sales in two hours. It now stops at "3 or more", and the card says "busy" only.
- Weekly leaderboard rewards went to the top three even in a week nobody came, and a failed read scored everybody nought. Both stopped. Leaderboard levels now use the shop's own steps.

## M137, a line for each
- LOGGING-AUDIT-4: open by choice. Types are tight; 38 places still write the AI log without reading the error, and a test stops more being added.
- WAITUNTIL-COLUMN-FIX: closed. The column tests in `lib/db` check names against the live shape; none found wrong here.
- CACHE-EPOCH-2: closed. The council cache lasts five minutes and changes with each sale, so a deploy cannot serve old answers for longer than that.
- CRON-1: closed by the dispatchers. 29 crons, 71 jobs, each on the safety list. Ten route folders are still not scheduled: clv-outcomes, clv-weekly, durable-check, flash-outcomes, flash-revenue, generate-briefings, retention-purge, reviews-weekly-digest, run-scheduled-reorders, training-reminders.
- COMMAND-PORT-1: closed. The command bar already uses the same prompt rules (`getSystemPrompt`).

## M138, a line for each
- TZ-2-LIB-FIX: closed. Last three fixed +10 readers now use `wallClockReader` in `date-au.ts`.
- MEMORY-DEDUPE-1: closed. Writers check first; the weekly job (Mondays) joins exact twins and keeps the other as replaced.
- MONITOR-1: closed in code. It needs ALERT_WEBHOOK set; not checked here.
- RICH-2, RICH-3: closed. The blocks and the proposal card are in `BlockRenderer.tsx`.
- SPELLS-1: closed. `lib/anim/spells.ts` and `/docs/spells`.

## Proof
Deliberate breaks: nine, each turned a test red (one did not at first; the test was made sharper). Pressed at 384 wide on the pretend shop: `scripts/phone-pass/agents-flow.mjs`, 12 steps.

## Not proved
- No real paid run has been stopped by a limit, and no real outside server has changed a tool. Both are proved with fakes only.
- Not looked at on a 1280 wide screen. No production build here.

## For a person to check
- Hire The Stock Watcher, let something run low, and see the draft within the hour.
- Decision: the old "BUSY NOW" chip in the community feed and on live streams still shows without the new switch. Live streams also show a sales count. Should both follow the switch?
