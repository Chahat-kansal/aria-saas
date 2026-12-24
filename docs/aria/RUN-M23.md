# RUN-M23: one cache for what the screens read

## SUMMARY (24 Dec 2026)

Branch `m23-react-query`, worktree `/home/claude/wt/rq`, based on `e88a7eab`. Not pushed. No DDL, no production write, no model call.
Phases 1 to 3 done. Phase 4 (further screens) not started: handed back after phase 3 as asked.

**What changed for the owner**
1. Save something on one screen and every other open screen reads again at once. The next screen opened reads again too.
   Hours, approvals, clock-ins, stock, orders, feature switches and the business name are each held by a test on the real screens.
2. A switch or an approval that the server refused now goes back at once and says why. Before, some stayed flipped until the next visit.
3. Switching business empties everything held, in every open tab except the till.

**Requests on opening the dashboard** (Chromium, 384px, pretend database, same script before and after; one run each)

| | Before | After |
|---|---|---|
| First opening of the day | 33 | 30 |
| Opened again (full page load) | 31 | 29 |
| Come back to from another screen | 20 | **12** |
| The briefing, asked for on first opening | 3 times | once |

Opening from cold barely changes: nearly every request there is a different question. The gain is on moving around, and it is
mostly the answers a model may write (briefing, morning summary, wins, activity): kept for five minutes, not asked again.
Counts moved by 1 or 2 between earlier runs, because the page pings two addresses to warm them.

## Preflight

- `@tanstack/react-query` was not installed and nothing used it. `swr` sits in the lockfile as another package's dependency; no screen uses it.
- No provider: `src/app/providers.tsx` is an empty wrapper.
- Four helpers existed already, and are reused rather than replaced: `loadJson` (reads, with a timeout), `saveFetch` (313 calls),
  `apiFetch`, `shareRequest` (one running request shared, nothing kept). `ApiErrorToaster` shows their failures.
- The business id: `BusinessProvider`. `DashboardShell` draws nothing until it is known, so waiting for it costs no time.
- Offline queues: the stock staff app, the till and the staff clock each have their own. None touched.
- The index says 2,019 raw calls. Measured from the syntax tree: **1,886 in 585 browser files** (about 942 GET, 640 POST, 192 PATCH,
  73 DELETE, 17 PUT, the rest worked out at run time).

### How the package was added

`npm install --package-lock-only` in a scratch folder made the `package.json` and lockfile lines (2 packages, no install scripts).
The two archives were fetched with `npm pack`, their SHA-512 matched the lockfile, and they were loaded once from a scratch folder.
Then the new folder `node_modules/@tanstack` was moved into the shared `node_modules` in one step. Nothing that was there changed.
This worktree's `node_modules` was a symlink; it is now a hard-linked copy (the fast dev server will not follow the symlink).

## Phase 1: the provider and the client

`src/lib/query/`: `client.ts` (rules), `use-read.ts` (`useRead`, `useReader`, `useOnDataChanged`, `useFill`), `changed.ts` ("something was
saved"). `QueryProvider` sits inside `BusinessProvider`.

| Rule | How |
|---|---|
| Keys always carry the business | `['aria', businessId, url, body?]`, built in one function |
| Emptied on switch, sign-out, or a different person signing in | `QueryProvider`; a switch in another tab is followed (not on `/pos`) |
| Errors are shown | by the screen (`quiet`) or as one toast, however many reads fail together |
| 401 leads to sign-in | a read asks who is signed in first (some routes answer 401 for their own reasons). A refused **save** never leaves the page: it gets a Sign in link, so what was typed is not lost |
| A write is never repeated | writes do not go through the cache; `saveFetch` sends once. Reads are tried twice more, only when the line drops or the server falls over |
| Reads that cost money | `costly`: asked once, kept 5 minutes, never repeated by coming back, saving or failing |

Decision: a save makes **everything** on screen read again; there is no table of which write touches which screen. A missed line in such a
table is the fault being fixed here. `alone: true` is for the few saves that change nothing shown.

## Phase 2: the guard

`raw-fetch-rule.test.ts` reads every browser file's syntax tree. A file not on the list may not call `fetch`; a listed file may not call it
more than its number; finished files must leave the list. Lower it with `npx tsx scripts/raw-fetch-list.ts`.

## Phase 3: the screens

Dashboard home and its frame, team and staff, roster, timesheets, leave, payroll, orders, inventory, settings (business details, hours, locations,
features), approvals, autopilot, Aria Brain.

Faults found on the way and fixed:

- **Settings said "✓ Saved" whatever the server answered**, and its undo for a refused feature switch could never run (`saveFetch` does not throw).
- **`/api/aria/approve-action` said ok when the database refused the answer**, and carried out the action anyway. That is "approve did nothing and
  stayed pending". It now stops and says so.
- **The theme was written on every page open**: dark first, the saved choice a moment later. Now only choosing writes it.
- Stock value and on-hand figures did not move after an adjustment until the page was reopened.
- Orders read the whole product list only to learn the business id.
- Sales that could not be read showed as A$0 on the dashboard; now a dash and a sentence.
- A dropped connection on a staff profile said the person did not exist.
- A staff profile's visa check sent two requests whose answers were never used.

What a person is typing is never read over: hours, business details, an unsaved roster week and typed order quantities each have a test.

## Tests and mutations

`query.test.ts` 13, `raw-fetch-rule.test.ts` 7, `screens.test.ts` 21 (the real screens in jsdom), `approve-action.test.ts` 3.

- Mutations: phase 1, 11 of 11 red. Phase 3, 20 tried. Three stayed green at first. Two were weak tests and were strengthened until red
  (hours being typed; a form opened on an old answer). One was a badly made mutation, remade and red.
  Phase 2, 1 of 1 red (a `fetch` added to a component). The roster guard is held twice,
  so taking one half out stays green; taking both out is red. `approve-action`: both lines red.
- Full unit suite, once at the end of phase 3: 7,840 of 7,841. The red one, `run-job.test.ts`, is red on the base commit too: its figure check
  reads the 25th in today's date as "$25.00". Already fixed on `feat-138` (`96478070`). After that run: the week's labour figures were
  rearranged for the canon rail and the approvals note was added; `src/lib/query` was run again, the full suite was not.
- Type-check: every file this branch changed and all they import, 0 errors. The whole-repo check was starved of memory that night; it
  passed on the merge with ship-4 (last section).
- Canon rail: pass. eslint: 0 errors. `npm run build` not run (the brief says Vercel builds it). `eval:ask` not run: no Ask code changed.

### Found in the browser, not by the tests

- **A paid loop, mine.** The morning summary answers 200 with an `error` beside its figures when no AI is connected. The cache read that as a
  failure, and the page asked for a fresh paid answer every 3 seconds. Fixed (`partial`), and the page's own retry, which had no limit
  before this sprint either, now happens once. Both have a test. Of the 93 routes this branch reads, it is the only one that answers this way.
- **Approve on something raised several times.** One yes answers one of them, by design. The line used to vanish and be back at the next visit.
  It now stays and says how many are still waiting. Whether one yes should close them all is a decision for Chahat (parked: it changes
  what is recorded as approved).

### Seen on a screen (`scripts/phone-pass/rq-flow.mjs --part flows`, 384px, real buttons, pretend database): 9 of 9

- Staff page said "Open: Fri, Sat 07:00-16:00". Hours changed in Settings, back without a reload: "Fri, Sat, Sun 10:15-16:45".
- Approve on a decision raised four times: approved rows in the database went from 2 to 3, and the page said the other three are still waiting.
- An approval that moves money still asked for the password first (an earlier run pressed that one, and nothing was approved without it).
- Dashboard, orders, inventory, roster and autopilot: no wider than the screen, no error.
- After a save the changed list is asked for twice on the screens that also reload themselves. Harmless; one to tidy in phase 4.

## NOT done, and why

- Phase 4. 534 files and 1,732 calls are still on the list. Largest: warehouse 95 (parked), `components/pos` 89, `pos/settings` 83.
- In the phase 3 areas, still raw: 8 smaller settings pages (sharing, connections, capabilities, reports, supplier websites, security check,
  activity log, ABN look-up), staff training, two file downloads.
- Not seen on a screen: a real login running out, two real tabs, and anything on `/pos`. All but `/pos` have a jsdom test.
- `/pos` pages have no `ApiErrorToaster`, so a refused save there is still silent. That was so before; it needs its own small job.
- `shareRequest` has no callers left. Kept in case another branch imports it.
- The till, the stock staff app's queue, Ask Aria's streaming and the protected files: not touched.

## Changes a later sprint

- New reads: `useRead`. New saves: `saveFetch` (`inline: true` when the page shows the refusal itself).
- Merging: another branch that adds a raw `fetch` to a screen will turn the guard red. Move the call, do not raise the number.

## Merge of ship-4 (25 Dec 2026)

- `ship-4` (TEAM-4, feat-138, external-links, column-truth) merged in: `92f1df25`, then its later tip `31a989aa` in `15a2c19f`. Four files conflicted;
  ship-4's pages were kept and read through the cache. On the team files only the reads and saves changed, for team-5's sake.
- New raw calls moved, not added to the list: the Today page, `TeamList`, `RosterDraftPanel`, `TimesheetExport`, performance, compare, daily limit,
  chat tags, edit customer, the customer account's consent switches, the in-store basket. List: 533 files, 1,719 calls.
- `lib/api/download.ts` fetches a file (CSV, PDF). The payroll download had moved to a new file, and a new file may not call `fetch`.
- The guard's rule no longer counts naming fetch's type, comparing it or replacing it; keeping it to call later still counts
  (`CommunityGate` holds a guest's saves that way). It has a test.
- `saveFetch` now does both: ship-4's "Saved, except for ..." and telling the screens to read again.
- "What Aria will use" on the roster page follows new hours while it is open, and after coming back. Test on the real panel; its mutation is red.
- Whole-repo type-check on `92f1df25`: **0 errors**, 5 minutes through the queue. `15a2c19f` adds only ship-4's own three code files on top.
- Tests: 1,374 of 1,374 in the areas touched before the commit, 1,240 of 1,240 after the second merge. The full suite was not run on the merge.
- Unused imports on the Today page came with ship-4; left alone because team-5 is editing that file.

- Browser, 384px, 13 of 13. On the roster page "What Aria will use" said Mon to Sat 07:00-16:00; hours changed in Settings, back without a reload:
  every day 10:15-16:45. An earlier run failed its first step: with the box starved, building one route took 48 s, longer than the 30 s a read
  is given, and the panel said it could not be loaded. The script now builds the routes first. The app was not changed for it.
