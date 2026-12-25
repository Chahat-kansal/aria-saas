# RUN-COLUMN-TRUTH — every database call names something real, and reads its answer

*24 Dec 2026. Branch `column-truth`, based on `e88a7eab`. Not pushed. No database change, no production write, no message sent.*

## Summary (read this first)

- **Wrong names: 105 found, 80 fixed, 25 left.** The earlier scan had been fixed down to 64 mismatches. A stronger scan found
  105, because the old one could not see queries built in steps, objects filled in later, or a wrong value type.
  Of the 25 left, 14 wait for something you decide or apply, and 11 are not faults (checked by hand).
- **Saves nobody checked: 1,047 found, 436 fixed, 611 left.** 8 of them were never even sent. Money, stock and customer
  saves went first. The other 611, and 3,729 reads, will leave a line in the server log once one line is wired (see Merging).
- **Lists cut at 1,000 rows: 768 reads found, 713 fixed, 55 left with a reason each.** The database hands back at most 1,000
  rows and says nothing. Totals, reports, exports, agents and overnight jobs were adding up a part and calling it the total.
- **A test now guards all of `src/`.** A new wrong name, a save that is never sent, or a new unchecked save fails the push.
- **Three things to know:**
  1. **Several buttons work for the first time**: Calculate customer scores, Classify products for GST, Run AEO Analysis,
     bills of materials, assembly orders, Shopfront import, supplier talk "won / lost", BAS "Mark as lodged".
  2. **Four things would have started by themselves. They are off** until you turn them on (list below).
  3. **"Labour right now" no longer invents $25 an hour**, and wages with no pay rate are "not known" in the cash and
     profit figures, not $0.
- **Needs you:** `docs/aria/ddl-pack/23_column_truth.sql` (BAS "reviewed", Xero invoice link, and three smaller ones).
- Not checked in a browser or against the running site. The proof is tests against a stand-in that enforces the live schema.

## What behaves differently after deploy

**Works now, did not before**
| Where | What changes |
|---|---|
| Customers > Segments > Calculate now | saves scores (it sent a number where the table takes low / medium / high, and no name). Counts every sale, not the first 1,000 |
| Orders > Receive | names any line whose stock, expiry date or alert did not save. Expiry needs a location |
| Recipes | an ingredient with no unit no longer loses every ingredient on the recipe |
| Split bills (route only, no screen calls it) | a payment with no tip is taken |
| Kiosk loyalty sign-up | joining without a name works; the name is the part of the email before the @ |
| BAS | product classification saves; "Mark as lodged" saves. "Mark as reviewed" says it is not switched on yet |
| Supplier talks | "won", "lost" and "in progress" save. Profiles save, so talks can be drafted once supplier bills exist (0 today) |
| Run AEO Analysis button | runs. Invented dollar gains ("could unlock A$...") and an unsourced photo claim are gone |
| Receipt scan | a line that matched no product is named, not counted as saved. Square items keep their cost |
| Shopfront import | products and customers save |
| Social post numbers | likes, comments, shares and saves are kept |
| Lots | changing a lot's quantity writes a stock movement (the difference was always worked out as 0) |
| Warehouse receiving | a failed stock read no longer replaces the count with only what arrived |
| Bills of materials, assembly | save. A typed name must match one product exactly |
| Multi-area Ask answers | use the real business type and plan. Before, every business was treated as retail on Starter |

**Answers honestly where it used to say OK**
- A button whose save is refused now says so. Before, about 120 routes answered "ok" whatever the database said.
- "Already done" in receiving, transfers, stocktakes and holds now means that. A failed save used to read the same way.
- Set stock to a number: a failed read stops it. It used to treat the current stock as 0 and add the whole number.
- Transfers: if the lines cannot be read, the transfer goes back a step, so trying again works.
- Stripe: a subscription change that does not save is answered with an error, so Stripe sends it again.
- "Your order is ready" is sent only after the order is really marked ready.
- Expiring visas (dashboard) no longer lists visas that have already expired.

**Off until you turn it on** (`agent_settings.config`)
| Setting | What it would start |
|---|---|
| `customer_acquisition` · `website_writing: true` | a weekly run that writes a description, FAQs and a post per business, up to 4 AI calls |
| `flash_revenue` · `publish_community_posts: true` | flash posts go live. Without it they are saved as drafts |
| `flash_revenue` · `enabled_triggers` naming `competitor_promotion` | a cheaper competitor can trigger a suggestion, or a discount in auto mode |
| `competitor_watch` · `watch_scanned: true` | every competitor a scan finds goes on the daily paid check |

There is no screen for these four yet.

**Labour and wages**
- `labour-realtime`: rates come from the one resolver. New fields `labour_known` and `unpaid_rate_names`; the old fields keep
  their type and cover only the people whose rate is known. The owner page shows "Unknown"; the Agents page shows "At least $X"
  and who has no rate.
- Reconciliation: one unpriced shift makes payroll, opening and closing cash, labour, total expenses and EBITDA null. Cash risk
  is never left at "low" in that case. The screens show "Not known", and the written summary is told to give no figure.
- **You may see "Not known" often**, because few staff have a pay rate on file.

## What is left

**14 waiting (`scripts/db-shape/known.json`, "left")**
| Where | Waits for |
|---|---|
| sign-in list and sign out other devices (3) | `docs/aria/DDL-AUTH-HARDEN-1.sql` |
| tool permissions (2) | `ddl-pack/14` |
| bank details last seen on a supplier's bill (3) | `ddl-pack/16_gaps1` |
| TikTok connection (1) | `ddl-pack/16_broken_writes_1` |
| Xero invoice link, supplier on/off (2) | `ddl-pack/23` |
| charging a business per reel (3) | your decision. No screen calls it, so nothing is charged |

**11 not faults ("fine")**: admin cost list (2), admin support (3), autopilot priority, customers churn filter, hardware test
print, CSV migrate source, and the `admin` role in two manager PIN checks (left alone: it lets nobody in).

**Not done**
- 611 saves still ignore their answer. Once wired they are logged, and the per-file count in `unread-writes.json` can only go down.
- 3,729 reads ignore their error. Logged only, once wired. A screen can still show "none" when the read failed.
- Reading a field that was never selected (`row.total_price`) is not covered by the scan.
- Completed online orders are still never archived. The customer page finds "your usual" among them, so archiving would empty it.

## Lists cut at 1,000 rows (25 Dec 2026)

**What was wrong.** 768 reads of tables that grow (sales, sale lines, customers, products, stock movements, shifts and so on)
could stop at 1,000 rows, or at a smaller limit written in the code. Lists of ids too long for one address failed outright.

**What changes after deploy**
- Totals, best sellers, customer counts, reports and exports cover every row. **For a shop with over 1,000 rows in a period, the
  figures go up.** They were short before.
- A list is now all or nothing. If one page cannot be read, it never passes for the whole.
- **Money that leaves the app stops instead of showing $0**: Xero sync, BAS and its export, reconciliation, finance overview,
  payroll export, scheduled reports, weekly report, daily summary, POS dashboard, business export. The page or job gives an error.
- The live figures in `live-monitor.ts` read columns that do not exist, so revenue was always $0. Fixed. No screen calls it today.
- The business summary for chat was told "500 sales" when there were more. It now gets the real count from the database, only
  completed sales, and the lines of the newest sales in place of a random 200.
- The expiry "dollars at risk" uses the one cost resolver, so a recorded purchase price comes before the catalogue's estimate.
- Big shops wait a little longer on some reports: 1,000 rows per request.

**The shop's own day.** In the files touched, "today", "this month", the hour of a sale and the weekday now follow the shop's
time zone. Before, some used London time or Sydney time. This covers stock waste and adjustments, cash movements, hourly heatmap, live staffing,
flash revenue, winback, page insights, the marketer's plan, weekly report, dashboard, portfolio and wholesale month to date.

**55 left, in 28 files** (`scripts/db-shape/cut-short.json`, each with its reason)
- 18 in `src/lib/aria-tools.ts`: fixed on branch ship-3.
- The rest are one cart or one bill, a sample for a prompt, a queue the next run continues, or a spending limit.
- Six decide who gets a message: three limits (100, 200 and 500 people), the NPS survey, "launch winback" and review requests.
  Reading more rows would send more messages, so that is your decision. No bulk send reaches more people because of this work,
  except where a long list of customers used to fail outright (NPS, scheduled campaigns): those now go to the people chosen.

**Not fixed: the shop's own time in** booking reminders (changes when customers are contacted), warehouse delivery weekday,
inventory due dates and the expiring list. The scan cannot see a read made through a helper that is given the table name.
Two such helpers were found by hand and fixed; there may be others.

## How it is guarded

- `scripts/db-shape/snapshot.sql` + `build-snapshot.ts`: rebuild the schema snapshot. Read live 24 Dec 2026: 517 tables and
  views, 62 functions. The rebuild matched the old file except 4 small items, all real changes.
- `scripts/db-shape/scan.ts`: TypeScript parser, no pattern guessing. `--errors` lists unread answers.
- `src/lib/db/db-shape-rail.test.ts`: covers all of `src/`. `fixed-files.json` is gone because it is no longer needed.
- `scan.ts --unpaged` and the same test: a new read of a growing table that can be cut short fails the push.
- `src/lib/pos/read-all.ts`: `allRows`, `allRowsFor` (100 ids at a time), `orStop` (money).
- `src/lib/db/saved.ts`: `must()` stops, `noted()` logs and names it, `not_saved` goes back to the screen (`saveFetch` shows it).
- `src/lib/db/log-refused.ts`: logs every refusal once per ten minutes, without the values that were sent. **Not wired yet**: it needs one line in `src/lib/supabase-fresh.ts`, which another branch owns (see Merging).

## Tests changed, and why

- `labels.test.ts`: asserted an upsert the live index refuses every time.
- `metrics-error.test.ts`: asserted a retry that existed only because the column names were wrong.
- `import-pack.test.ts`: followed a renamed variable.

## Proof

- Mutation checks: 18 of 18 went red. Two of my first attempts did not change what the test looks at; I corrected those and re-ran.
- LLM cost: +$0.0007 per business per day mid, $0.0057 high (`column_truth_repaired_calls`).
- The 1,000-row work: 3 of 3 went red. The first try at `orStop` stayed green, because nothing tested it. I added the test, and then it went red.

## Merging

- `src/lib/supabase-fresh.ts`, in `freshFetch` after the fetch: `if (!res.ok) await logRefused(input, init, res)`
  (from `@/lib/db/log-refused`).
- ship-3 and this branch both changed `src/lib/aria/ask/strategies/answer-council.ts`: keep both sides (its `waitUntil`, these `allRows`).
- After ship-3: take the `src/lib/aria-tools.ts` entry out of `cut-short.json`. The test asks for it. `read-all.ts` has additions here.

## Gates

25 Dec 2026:
- `tsc` over the whole repo: 0 errors. After it, one sum in `proposal-council.ts` was reworded; that file was checked again on its own,
  with the agent and Aria tests (2,787 pass).
- `vitest`: 784 files, 7,686 tests, all pass. `eslint`: 0 errors on the changed files. Canon rail: pass.
- **Not run:** `npm run build`, the pre-push hook, `check:live`, `eval:ask`, the smoke tests, any browser check.

**Found on the way.** `run-job.test.ts` goes red on the 25th of any month, on `main` too: today's date vouched for a made-up
"$25.00" in a background job. Branch ship-3 already has the better fix, so this branch carries ship-3's two files unchanged.
