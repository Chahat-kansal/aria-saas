# RUN-MS-RULES: age checks online, alcohol hours, post times, the shop's papers, orders in cases

27 Dec 2026. Rows M222, M224, M180, M277, M116. No database change. No model call added.

## What each one does now

- **M116 cases.** The cause: the order page saves lines in cases (`pos_purchase_order_lines.quantity_cases`), and receiving used that number as single items, ignored "Items", and looked the cost up in another table, so no cost was kept. The cost resolver read the price of a case as the price of one. Now a line is turned into single items once, when it is saved, and that answer stays on the line. If nobody has said how many are in a case, the order page and the receive screen ask; nothing guesses 1. The staff stock app can now receive these orders too (they showed there with nothing on them). The weekly automatic order saved single items as cases; fixed.
- **M180 post times.** The publisher runs every 5 minutes. Whoever moves the post out of waiting sends it, so two runs send it once. Every place that made a time used the server's clock or Melbourne winter time; all use the shop's clock. A post for a platform that is not connected, or Instagram without a picture, says so and is not scheduled. A post cut off part way is marked for the owner to look at and is never sent again by itself. The saved connection is encrypted and was sent to Facebook still encrypted by this publisher; it is now read properly.
- **M222 age.** Before an order with 18+ goods is placed the customer gives a date of birth. It is compared with today and dropped. The line on the order is marked 18+. Staff, and the shop's driver on their own link, press ID checked or Refused with a reason; until then the order cannot be marked as handed over. Refusals at the till are kept too, with no signal as well. Compliance, Refused sales: the list, to print.
- **M224 hours.** Compliance, Hours you can sell alcohol. Outside them the till asks or stops, online ordering does not list alcohol and says why, and the order route refuses it. Not set means no change.
- **M277 papers.** Licences, registration, insurance and lease with end dates on the compliance page. One that can close the shop is told two months ahead, the others one month. First thing under Needs you, plus one notice in the bell from the daily certificate run.

After the merge with M15: the post job asks the one switch place (`lib/agents/switch.ts`, name `social_posts`). Off, or cannot be read, and nothing goes out. No screen sets that switch yet. The licence rows are in the one Needs you list with the super and booking rows.

## Checked
Seven deliberate breaks each turned a test red: last night's hours, the age question, the hand-over rule, sending once, the case count, the lease, the switch. `scripts/phone-pass/rules-flow.mjs` presses the real buttons at 384 wide against the pretend shop. Not walked at 1280.

## The till: what was touched
`terminal/page.tsx` and `terminal-next/page.tsx`: two lines at the top of `processSale` (nothing at all when no hours are set), one line in the ID box, and imports. The hours arrive with the item list (`lib/pos/feature-choices.ts`, `api/pos/products`), which the till already keeps for no signal. Not touched: `src/lib/hardware`, receipts, the register.

## What the regulators say (read 27 Dec 2026)

| | At the order | At hand-over | Records |
|---|---|---|---|
| Victoria, liquor | A first-time customer confirms they are 18 or over before ordering. For a gift, both people. | Only to the person who ordered, with ID. Never to a minor or someone drunk. Same day: never left unattended. Finished by 11 pm. | Each failed delivery: reason, date and time, postcode; and the number of successful deliveries. Sent to Liquor Control Victoria by 30 July each year. |
| New South Wales, liquor | The buyer must give their date of birth (once, if the shop keeps it). Same day: verify 18+ by an accredited provider, a document check, or a statement that ID will be shown. | Same day: check ID if they look under 25; otherwise ID or a signed declaration. Not to anyone drunk, not left unattended. 9 am to midnight, Sunday to 11 pm. | Same day: every refusal and its reason, kept at least 12 months. Reports each half year. |
| Tobacco, both states | The state pages read say nothing about online sales. The Commonwealth guide says an online shop must limit its pages to people 18 and over, and show a plain text price list with the warning, no pictures. | New South Wales: ask for ID if they look under 25. | None found for refusals. |

Pages:
- https://www.vic.gov.au/sites/default/files/2026-07/Alcohol-delivery-checklist.docx
- https://vic.gov.au/failed-packaged-liquor-deliveries
- https://www.vic.gov.au/supplying-liquor-person-who-makes-premises-request
- https://www.nsw.gov.au/business-and-economy/liquor-and-gaming/liquor-licensing/licence-responsibilities/same-day-alcohol
- https://www.nsw.gov.au/business-and-economy/liquor-and-gaming/liquor-licensing/licence-responsibilities/underage-drinking-laws
- https://www.nsw.gov.au/business-and-economy/liquor-and-gaming/news/same-day-delivery-age-verification-requirements-update
- https://www.health.vic.gov.au/tobacco-reform/tobacco-retailers and https://www.vic.gov.au/stay-compliant-your-tobacco-licence
- https://www.health.nsw.gov.au/tobacco/Pages/tobacco-retailing-laws.aspx and https://www.health.nsw.gov.au/tobacco/Pages/retailer-sales-to-minors.aspx
- https://www.health.gov.au/sites/default/files/2024-11/guide-to-online-point-of-sale-advertising-requirements.pdf

Two could not be opened: Victoria's off-premises requests page, and New South Wales' self-audit checklist CL1017. The Acts themselves were not read. This is a reading of the public pages by a machine, not legal advice.

## Not done, and why
- The delivery cut-off times above are not enforced; the alcohol hours cover the order and its pickup time only.
- Tobacco online: Aria's shop pages show pictures. Whether to take tobacco off online ordering is the founder's decision.
- The licence number on the shop's page (both states ask for it) and New South Wales' self-exclusion are not built.
- Alcohol hours are one set per business. Two sites with different licences need one each.
- Orders already received wrongly in the past are not changed. A price on an old line whose case size is unknown now gives no cost instead of a wrong one.
- Scheduled posts go to Instagram (picture) and Facebook only. Google, TikTok and video say so.

## Found
- Rejecting or cancelling an online order leaves its sale as it was. The refusal box says the money back is given from the sale.
- `nightly-sync` has a second, broken post publisher (a request with no method). It never sent anything and still does not.
- The kiosk order screen is refused by the order route unless the customer is signed in; that was so before.

## A person must check
- One real post to a real connected page, at a picked time.
- That Vercel runs `/api/cron/publish-scheduled` every 5 minutes after the deploy.
- The alcohol hours against a real licence, and the printed refusal list on paper.
