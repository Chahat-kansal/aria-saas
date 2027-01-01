# RUN MS-STOCK (branch ms-stock, 2 Jan 2027)

Done: M90, M140, M217, M267. Nothing pushed. No database change was needed and no draft was written. No message, payment or model call was made.

**M90 Undo.** `src/lib/undo`. What a change altered is read from the database before and after and kept in `aria_action_log`; undo puts back those columns only, or refuses with the reason if one moved since. Now: promotions (add, change, pause, delete), roster drafts (and changes waiting beside a published week), item on or off the menu, when a menu shows, opening hours, and the products list's bulk buttons. A bar offers it for 20 seconds; the list in Ask Aria keeps it for the hour. Publishing a roster now says it cannot be undone. A promotion a customer has used is not offered back after deleting.
**M140 Forecast per item.** `src/lib/forecast`. Average of the last four same weekdays, times a capped trend; public holidays by the shop's own past ones; weather only where stored (today only, so far). Tested on the last 28 trading days from what came before each, and put beside "same as last week". On the production plan, Smart Reorder, the reorder panel and the staff stock app.
**M217 How-to.** `src/lib/staff/how-to*.ts`, inside "Ask about me". Only the shop's own lines are shown, with the page. The cheap model only points at a page and line numbers, 15 a person a day, est. $0.0048/business/day. "Nobody has written that down yet" has Ask a manager: managers' inbox, and the owner's Handbook page with Write the page.
**M267 Report ways.** `src/lib/reports/deliveries*.ts`, Settings, Scheduled reports. Phone alert and up to five texts per report, both off until picked. Each send is claimed on a list before it goes. The text has no figure; its signed link closes after 14 days. Send again, and Check what arrived.

Found and fixed: pausing any promotion from the Promotions page turned it into "percent off"; undoing a stock change moved only the old copy, not the real count; undoing a mark set every item to the opposite, including those that were already so; the production plan's "average a day" was an average per sale line; two writes to a settings document in one millisecond could both win.

What others do: Lightspeed suggests forecast minus stock from six weeks of sales and says plainly it may be wrong; Fourth compares forecast with actual by day, because weekly totals hide misses. Taken: by day, shown beside the item. Reversa (a Shopify undo) compares before, after and now; taken, but a clash refuses the lot here instead of undoing part.

Limits: a report made in Ask Aria or Team is listed after it goes and is sent again from there. Undo of several rows is checked first, then written row by row; if one moves in that instant it says how many went back. Menu layout, CSV import and price-list edits are not in undo.

Deliberate breaks that went red: undo ignoring a later change; roster undo ignoring one; the forecast using later days (that test was first too weak, and was rewritten); a made-up line number; an allergen line shown; a send not claimed.

Looked at, 384 wide, pretend shop: `scripts/phone-pass/stock-flow.mjs`, and `how-to-flow.mjs` with SHOP=big.

A person must check: one real text and one real phone alert; that the ClickSend account keeps delivery receipts to be asked for (without that a text stays "Sent, not known yet"); the how-to pointing with a real model.
