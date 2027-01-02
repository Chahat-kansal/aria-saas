# RUN-MS-TODAY (2 Jan 2027, branch ms-today)

Six items, one commit each and one for what looking at the screens found. No database change, no model call, nothing sent. Production build not run here: the coordinator runs it.

| Item | What a person can now do |
|---|---|
| M28 | One line at the top of Home and the till: today's completed sales beside what is usual, the next delivery, what waits for the owner. Under four past same weekdays it says there is no forecast. |
| M94 | Cash flow: "Spendable today" with every line of its working and what is not in it. New tab "Money in and out", by source and by shop. What Aria recorded and what the bank saw are never added together. |
| M110 | `/print/lender-pack`, linked under Spendable today, the owner only: 6, 12 or 24 whole months, to print, save as PDF or take as a spreadsheet, each part with its source, and a list of what is missing. |
| M122 | A confirmed bill keeps all its lines with what was done to each, and is listed on Receipt scan with the price on the bill before. Uses `pos_receipt_scans.line_items`; no new table. |
| M214 | Future prices and the what-if tool show what each past price change did to the amount sold, read from a year of sales. Under three measured changes it says it cannot tell. |
| M56 | Up to six live numbers kept on Home. Asked for the same one three times over two days: Home offers it once, and No thanks is remembered. |

## Changed for people who use it now
- **"Safe to spend" on the phone and in Ask Aria is lower than before.** GST on sales now comes off it, for this quarter, and for last quarter until its BAS is marked as lodged or its due date passes. GST that can be claimed on bills is not counted, so it may be too careful.

## Found
- **Receipt scan saved the wrong stock count.** With an unticked line above it, an item got the count typed for another line. Fixed. Stock already saved that way is not corrected.
- Receipt scan said "Done" when a line failed. It now names what was not saved.
- The till's line was drawn under the till's backdrop and could not be seen, with every test green. Only the picture showed it.
- The replay sets the new read aside, as it does for earlier additions (`scripts/pos/terminal-replay.mjs`).

## Limits
- A supplier bill has no paid date, so it is listed on its invoice date. Bills, expenses, wages and bank lines name no shop.
- Who is signed in on the till is what the till says, as elsewhere. On a till with nobody signed in by PIN, takings stay hidden once the shop has staff logins.
- Emailed bills already waiting before this have no saved scan to mark, so their lines are not kept.
- Not done: the model bench for M122; Xero and MYOB sending, which stay ready to connect.

## Proof
- Till replay 73/73 on both tills. Deliberate breaks turned a test red on every item; one (a short special counted as a price change) did not at first, and its test was tightened.
- `scripts/phone-pass/today-flow.mjs`, 384 wide, dark look. Every step passed in at least one run, not all in one run: the development server restarts under load. The light look and 1280 were not looked at.

## A person must check
1. The line on a real till during trade, signed in as a barista.
2. "Spendable today" against a real bank balance and the accountant's GST figure.
3. One real bill confirmed on Receipt scan, with one line unticked above a ticked one.
