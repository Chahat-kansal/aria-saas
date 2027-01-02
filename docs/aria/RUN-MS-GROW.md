# RUN-MS-GROW (2 Jan 2027, branch ms-grow)

Seven items. No database change, no model call, nothing sent, nothing posted. Production build not run here: the coordinator runs it.

| Item | What a person can now do |
|---|---|
| M204, M180b, M180d | Social page: one post draft a day at most, with the reason and its figures, when an item sells at least twice its usual, a member reaches a level, 12 weeks or more of an item is in stock, or the quietest weekday is tomorrow. Waits for Approve. Off switch. Never about anything 18+. Analytics: sales in the three hours after each post beside the same hours in past weeks. |
| M208 | The shop page shows open now, address, Menu, Book, Directions, Call, tables free today, photos, newest Google reviews, hours. Search data has hours, address and phone. Share page: steps for an own web address. |
| M282, MB8 | One answer for stock and tables in the website chat, kiosk, phone and item page. Says when it was last counted or sold; otherwise "ask the shop". Never a count. |
| V8 | Chat and phone look up a table, read the booking back, and book on a plain yes, by the booking page's own steps. A deposit gives a pay link in chat; on the phone nothing is booked. |
| M93h, V10 | `/print/trading-record`, linked under Spendable today, owner only: up to 24 whole months of sales and trading days. A link for 7, 30 or 90 days, with a code and QR, that the owner can stop. Made from the lender pack. |
| V16 | Onboarding, details step: reads the site the owner types and fills in only what they leave ticked. Confirmed hours are used at setup. |
| M97e, MB3 | `/[slug]/receipts`: a signed-in customer's receipts from every shop, linked from History. The regulars brief says if the usual is in stock and who served them last. |

## Changed for people who use it now
- **Website chat setting "Exact stock numbers" no longer shows numbers.** It now says low, medium or good. The kiosk says "Nearly gone" instead of "Only 2 left".
- **A shop with booking hours set up and chat on** now takes chat bookings by fixed questions, not by the model. Shops without booking hours are as before.
- Drafts from the till are on for every shop with Facebook or Instagram connected, until the owner turns them off.

## Found
- The item page sent the exact stock count to the browser. Fixed.
- The Social page hid drafts with no time once a shop had 100 posts with one. Fixed.
- On the light look the Social page's titles and captions could not be read. Fixed for the page; its Connected Accounts card is still dark.
- **Not fixed:** setup gives every new shop made-up hours (Monday to Friday 9 to 6, Saturday 9 to 5, Sunday 10 to 5) unless hours came from their website. The shop page now shows them to customers.
- **Not fixed:** the site reader checks where an address points, then connects. An address that changes in between is not caught. This was so before.

## Limits
- Own web address is by forwarding: the address bar then shows ariaos.site. Keeping their own name there is not built.
- Last counted comes from stocktakes that set the date on the stock row. An item never counted that way relies on its last sale.
- Reviews show only if Aria has read them from Google.
- The website reader knows search data, addresses and hours in common forms, and "item $price" lines. A site drawn by script or a PDF menu gives little.

## Proof
- Deliberate breaks turned a test red on every item. Two did not: both are covered by a second check. One showed a gap in the tests, now filled (the booking step refusing a taken time).
- `scripts/phone-pass/grow-flow.mjs`: every step passed in at least one run, not all in one run. The development server restarts when it runs out of memory. Looked at 384 and 1280; light look on the Social and Share pages at 384 only. The website reader was shown with a made-up answer.

## A person must check
1. Ring the number once a phone provider key is set, and book.
2. One real website through onboarding.
3. The first few drafts on a real shop: would you post them?
