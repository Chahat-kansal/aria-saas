# RUN-COLUMN-TRUTH — every database call names something real, and reads its answer

*24 Dec 2026. Branch `column-truth`, based on `e88a7eab`. Not pushed. No database change, no production write, no message sent.*

## Summary (read this first)

- **Wrong names: 105 found, 80 fixed, 25 left.** The earlier scan had been fixed down to 64 mismatches. A stronger scan found
  105, because the old one could not see queries built in steps, objects filled in later, or a wrong value type.
  Of the 25 left, 14 wait for something you decide or apply, and 11 are not faults (checked by hand).
- **Saves nobody checked: 1,047 found, 436 fixed, 611 left.** 8 of them were never even sent. Money, stock and customer
  saves went first. The other 611, and 3,729 reads, now leave a line in the server log when the database refuses them.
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
- 611 saves still ignore their answer. They are logged, and the per-file count in `unread-writes.json` can only go down.
- 3,729 reads ignore their error. Logged only. A screen can still show "none" when the read failed.
- Reading a field that was never selected (`row.total_price`) is not covered by the scan.
- Completed online orders are still never archived. The customer page finds "your usual" among them, so archiving would empty it.

## How it is guarded

- `scripts/db-shape/snapshot.sql` + `build-snapshot.ts`: rebuild the schema snapshot. Read live 24 Dec 2026: 517 tables and
  views, 62 functions. The rebuild matched the old file except 4 small items, all real changes.
- `scripts/db-shape/scan.ts`: TypeScript parser, no pattern guessing. `--errors` lists unread answers.
- `src/lib/db/db-shape-rail.test.ts`: covers all of `src/`. `fixed-files.json` is gone because it is no longer needed.
- `src/lib/db/saved.ts`: `must()` stops, `noted()` logs and names it, `not_saved` goes back to the screen (`saveFetch` shows it).
- `src/lib/db/log-refused.ts`: logs every refusal once per ten minutes, without the values that were sent. **Not wired yet**: it needs one line in `src/lib/supabase-fresh.ts`, which another branch owns (see the end).

## Tests changed, and why

- `labels.test.ts`: asserted an upsert the live index refuses every time.
- `metrics-error.test.ts`: asserted a retry that existed only because the column names were wrong.
- `import-pack.test.ts`: followed a renamed variable.

## Proof

- Mutation checks: 18 of 18 went red. Two of my first attempts did not change what the test looks at; I corrected those and re-ran.
- LLM cost: +$0.0007 per business per day mid, $0.0057 high (`column_truth_repaired_calls`).
- Gates are listed at the end, after the final run.
