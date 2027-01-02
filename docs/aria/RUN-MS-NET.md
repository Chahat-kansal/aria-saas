# MS-NET (2 January 2027)

Branch ms-net, not pushed. No database change, no model call, nothing sent, charged or refunded.

**M80, sign-ins kept locked**
- New Xero, Kounta, Lightspeed, Shopify, Google and TikTok sign-ins, the older Facebook one, and Aria's own Instagram token are saved encrypted, each for its own shop, through the one lock Square and Slack already use (`src/lib/integrations/token-store.ts` over `src/lib/encryption.ts`). Each was saved as plain text before.
- One saved unlocked is still read, and is saved again locked the next time it is used. No script touched a row. A sign-in nobody uses stays as it is.
- No key set up: the connection page says so, nothing is exchanged and nothing is saved. A connection that exists keeps working; its next token is kept in the form it had, because Xero cancels the old one at once.
- The influencer settings page no longer receives the token, only dots.
- Why not the database vault (`src/lib/connectors/vault.ts`): it holds only connections that have a row in `pos_oauth_integrations`; these live in other tables, which a dozen places find by "token is not empty".

**M77, one health score**
- One sum, no model: `src/lib/aria/health-score.ts`, read by `health-read.ts`. The menu, Home, the morning briefing, Ask Aria and the brain's reports use it. Canopy shows the menu's. No report carried a score; none was added.
- Starts at 100. Off: takings down more than a fifth on the week before, 15. Each counted product out of stock, 10, up to 30. More than one customer in ten not in for 60 days, 15. Each unanswered review, 5, up to 20. A staff visa ended or ending in 30 days, 20. Home lists each part and what it took off.
- Fewer than two parts to measure: "Not enough data yet". A part that could not be read: no score, and it says which. Before, a failed read counted as nothing wrong.
- **Whose numbers change.** Home: every shop, because the model made that number up from a sample; it now equals the menu's. The menu: shops with Google reviews waiting for an answer go down (the old sum read an older, separate reviews table); shops with a list of customers who were never recorded as in go up (they were called lapsed); shops with a product whose count was never entered go up (it was called out of stock); shops with one thing to measure lose their grade.
- Left alone, because they measure other things: the website's SEO score and the stock room's score.

**M112, one answer to what an item costs**
- The list of files allowed to read the catalogue cost themselves went from 38 to 8. Moved to the one resolver: competitor prices and price changes, delivery check, bill scan, supplier reorder, weekly order, expiring stock, the till's below-cost hint, supplier compare, Ask Aria's stock look-up, its planner and its product file, the weekly report, the staff stock app's offline list. Six more read the column and never used it; five were already clean.
- Eight others read the cost saved on a sale or in a supplier's price history. That is the right figure there, so they have a list of their own.
- **Figures that change, all for the better:** a cost with an order or delivery behind it now wins over the typed one; a made-up cost (exactly 40% of the price) and a missing one say "no cost on file" and not $0 or a 100% margin. The product file leaves the cost blank where it said 0.00.
- The till's hint said "discount puts item below cost" on items with no discount. Fixed.
- **Left for the founder, because they set what is charged:** a wholesale order line with no price typed is charged at the catalogue COST, before the customer's tier is looked at, so made-up costs are being charged as prices there; and an approved price change is silently lifted to the catalogue cost when it is lower.
- Till replay against live: 73 of 73 as expected, and 73 of 73 for the new look.

**M99, the evidence for a card dispute**
- "Get the evidence" on the dispute's card (Approvals, and the owner's phone) opens one page: the order, the times, the receipt, the hand-over or delivery record, the shop's texts and emails that name that order, refunds. "Save or print" makes the PDF. Owner only. Aria sends nothing.
- What Aria has no record of says "Not recorded", and is listed at the end, off the printed page, so the owner can add their own. If any part cannot be read, no page is shown.
- Left out: card details, the customer's phone and email, their other orders, and the address unless it was a delivery.
- Invoices and booking deposits get their own facts. For a payment link, gift card or top-up Aria holds little more than the payment, and the page says so.

**M188, approve from a link**
- Rules & alerts, "Approve from a link". Off until the owner turns it on; turning it off also stops links already sent.
- Each hour, outside quiet hours, one message for one decision by the owner's linked text or WhatsApp, or by email if neither went. At most 3 an hour and 8 a day. Never sent twice.
- The link works for 2 hours and once. It is signed over the title, words, lines and amount, so if any of those change it stops working.
- Opening it does nothing. The secret part is after a #, so a link preview or mail scanner never receives it; only a press on the page approves.
- Money, pay, bank details, prices, bills, refunds, security and anything Aria carries out itself say "sign in".
- **Found and fixed:** a YES by text could mark a connected-app request as approved while nothing was carried out. It now asks for the app, by the same rule (`src/lib/decisions/link-rule.ts`). The labels in Rules & alerts were almost invisible on a phone.

**Proof:** the real app on the pretend shop at 384 wide (`scripts/phone-pass/net-flow.mjs`), pictures looked at. Eight deliberate breaks each turned a test red. Not proved: a real text or email arriving, a real Xero or Kounta sign-in, a real dispute.

**A person must check:** that ARIA_MASTER_ENCRYPTION_KEY is set in Vercel as 64 or more hex characters. If it is not, no new service can be connected, and the page will say so.

**After the founder's answers (2 January)**
- **Wholesale.** A line with no typed price uses the customer's tier, or the list price, and never the cost. With neither, it says "Type a price", and the order cannot be sent, invoiced, confirmed or marked paid until somebody does. One rule in `src/lib/wholesale/price.ts` where there were three copies. Saved orders are not touched. Repeating an old order keeps its agreed prices, except a line at exactly the cost on file, which gets the customer's price. Aria's suggested order takes its prices from the same rule and not from the model.
- **Below cost.** The approval says so before the press: by how much, and what will be set. What is pressed is what is set. No real cost on file is said too. On Dynamic pricing (and "Apply all"), the pricing agent, the 30% expiry markdown, competitor price cards, the surcharge proposal and Ask Aria's price plans. Nothing can be set to zero or less.
- **Correction to the M112 note above:** the lift to cost was in the code that carries out an approved bulk price change, but that change is held back for review today, so no live approval reached it. It is gone either way.
- The expiry agent's own automatic markdown still stops at cost, and now records that it did.
- The order page was squashed to a strip on a phone; it now fits.
