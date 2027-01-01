# MS-MONEY: what the business made today

**Done**
- One set of sums (`src/lib/money/made.ts`, reads in `load.ts`). Home, Cash flow, the phone and Ask Aria (`get_money_made`) all show it. Sales less refunds, GST, cost of goods, wages, super, the day's share of monthly costs, and card fees.
- A cost that is not recorded is named with a link to fix it. The figure then reads "At most", "At least", "Lost at least" or "Not known yet: 12 items have no cost".
- Refunds count on the day they are given; voided and parked bills never count. A shift over midnight is shared by time worked. Two shops are shown apart, and sales with no shop on them stand alone.
- Cash days and Safe to spend appear only with a connected or typed bank balance. Only the owner can type one (kept in `agent_settings`, `money_today`; no database change).
- Phone: a Money card on top of Today opens the Money page. No new menu place.
- MB6: one promotion check (`src/lib/promotions/`): margin, enough stock, sold out, another offer, and what could not be checked. Used by the suggestion, Ask Aria's plan and idea, the slow-day text, the till's quick idea, every saved decision and every agent proposal. Offers agents put on named items by themselves are skipped when the item is sold out or already on offer.

**Not done, and why**
- Safe to spend does not take off GST, other tax or rent still to pay. The page says so.
- Extras chosen on an item (oat milk) add no cost: Aria records none.

**Proof**
- Tests for the sums, the reads (Perth, two shops, a refund, a void, a failed read) and the promotion check. Six deliberate breaks each turned a test red.
- Full suite 9,811 green, types clean. Opened in the pretend shop at 384 and 1280; its item costs are made up, so the figures there mean nothing. No production build, no real data, no model call. Ask Aria's wording was not tried with a real model.

**A person should check:** one real day against the till and the pay run; the monthly list on Cash flow is right.

## Second round (1 Jan 2027), on ms-1 25633cc5

**Done**
1. Saving monthly costs replaces only the monthly rows it shows. Receipts, dated bills and supplier bills in the same table are neither shown, copied nor deleted. Aria now always stamps a saved receipt at midnight on its day, which is how the two are told apart.
2. The phone's Sales and Labour tiles use the shop's own date and zone.
3. A shop can save a closing time after midnight, up to 6:00 am and 18 hours long (9 am to 5 am is refused as a slip for pm). One reading in `src/lib/trading-hours.ts`: `daySpan`, `lastNight`, `spanAt`. No database change.
4. Agents' whole-shop flash offers go through the promotion check. Stopped when another offer covers every item, when something would sell below cost, or when it could not be checked.

**Every reader of opening hours**
| Where | Now |
|---|---|
| Open badge: menu, menu by link, store, cart, locations, and the till's menu preview | `lastNight` / `spanAt` |
| Online ordering | Shows the badge only. No order route refuses by opening hours, before or now |
| Bookings: times offered, first set-up, Bookings page default | Times run to closing. The last start is before midnight, because a booking belongs to the date it starts on |
| Website chat: appointment check | `lastNight`, `daySpan`. Its hours text says "5:00 pm – 2:00 am" |
| Roster build, hours needed, open shifts, sales plan, roster drawing, night-fill detection | Built and drawn to closing. After midnight the next weekday's rules and sales are used |
| Made today, the phone's tiles | The day ends at closing time |
| Ask Aria: venue facts, calendar tool | Says open on last night's hours, and "closes next morning" |
| Ask Aria: business snapshot, query list, onboarding, setup guide, tour counts | Pass the times on or count rows only |
| Till refund watch, staff export watch | 1 am is last night, not "closed" |
| Flash revenue agent | A late shop uses its own hours. Others keep 7 to 22 |
| Labour agent | A late shop's own hours say when it is quiet |
| Licence hours (`lib/licence/alcohol.ts`) | Separate, untouched. A test holds a 2 am close with an 11 pm licence |

A test lists the files that may hold the two times without the helper; a new one turns it red.

**Not done**
- Reports and the dashboard's "Revenue today" still count midnight to midnight, so a late shop sees two different day totals. Changing every report is its own job.
- The hours editor was not opened in a browser this round.

**Rows that may already be wrong** (read only, not run). The old save deleted the receipt and wrote it back as a monthly cost, so nothing marks it. This lists undated rows whose name is not a usual monthly cost, for a person to judge:
```sql
select b.name as business, e.id, e.label, e.amount, e.created_at
from business_expenses e join businesses b on b.id = e.business_id
where e.expense_date is null and e.date is null and e.supplier_invoice_id is null
  and e.amount > 0 and e.created_at <> date_trunc('day', e.created_at at time zone 'UTC') at time zone 'UTC'
  and e.label !~* '(rent|lease|wage|payroll|salar|super|utilit|power|electric|gas|water|internet|phone|insurance|cogs|loan|subscription|software|account)'
order by b.name, e.created_at, e.label;
```

**Proof:** full suite 9,832 green, types clean. Putting the old save back turns the receipts test red; five other deliberate breaks each turned a test red. Two older tests had only one day's hours in them and now hold both nights.

## Third round (1 Jan 2027)

**Done**
1. **One day for late shops.** Home's tiles, live ticker and comparison use the trading day, like Made today, and say "trading day, to 2 am". Only "the last N days" moved: a report asked for by date stays on the calendar. Tax & BAS, Finance and Xero stay on the calendar date and tell a late shop so. This replaces "Not done" above. Ordinary shops ask for the same times as before.
2. **V6, supplier bills by email.** PDF, JPEG, PNG and WebP up to 10 MB, five files an email, go to the private `aria-files` bucket. The type is read from the file, not its name. A bill is read by the same code as a photographed one (`read-bill.ts`, moved out of the route) and waits on Receipt Scan. Opening it uses today's stock. The same file is never read twice; the same supplier and number is flagged, for photographed bills too. Flags: unknown sender, a sender that cannot be proved, look-alike address, other reply-to, changed bank details, a bill from a different supplier. The words of the email are never given to a model.
3. **M109, invoice chase.** Off until the owner has seen each text filled in. Days and words are theirs; threatening words are refused. 9 am to 6 pm, Monday to Saturday, not on public holidays, three days apart for one customer. Re-checked just before sending, so a paid invoice gets nothing. A stop for each customer. The old overdue emails step aside where it is on.
4. **M100, pay by card.** A button on the invoice page and in the invoice email, and payment links for anything else. Stripe's page takes the card. Only the signed `stripe-orders` webhook marks anything paid, and only for the exact amount. A wrong amount or a second payment marks nothing and puts an urgent card in front of the owner.

**No database change.** Lists and settings are `agent_settings` documents: `email_bills`, `invoice_chase`, `payment_links`.

**Decisions for the founder**
- **How a shop connects its own Stripe.** Card payment stays off until `pos_outlets.stripe_account_id` is set, and no screen sets it. I did not fall back to Aria's own Stripe account: every shop's money would land there. Online orders and gift cards already do that today.
- **The older overdue emails still go to customers** of shops with the chase off. One says "FINAL NOTICE" and "may be escalated", and sending an invoice switches them on. I left the wording alone.

**To switch on:** `RESEND_INBOX_WEBHOOK_SECRET` for email, `STRIPE_WEBHOOK_SECRET_ORDERS` for card payment.

**Not done**
- Invoices hold no phone number, so a text needs a linked customer with a mobile. The others get an email.
- HEIC photos sent by email are not kept. A PDF the first reader cannot read asks for a photo.

**Cost:** about $0.0006 a bill on this repo's price table, at most $0.012 a day (20 bills). Ask Aria's look-up is unchanged.

**Proof:** the full suite passes and types are clean. Six more deliberate breaks each turned a test red. The invoices page was opened at 384 and 1280, with the texts shown; Receipt Scan at 384 with no bills waiting. Not proved: a real email, text, Stripe payment or model read, and the list with a real bill in it.

Sources read: Resend "List Attachments"; the ACCC and ASIC debt collection guideline (April 2021).

## Fourth round (1 Jan 2027)

This replaces the third round's decision about how a shop connects its own Stripe.

**Done**
1. **M93d, each shop's own Stripe.** Settings, Payments has "Connect your Stripe", for the owner only. Stripe's own page does the set-up. The card says not connected, needs more details, connected, or not switched on in Aria. It can disconnect. The account id is made by Stripe, read back from Stripe, and saved to `pos_outlets.stripe_account_id` only once Stripe says it can take payments. An id written there any other way is ignored (`lib/payments/shop-stripe.ts`).
2. **Customers' card payments go to the shop's account or are not taken.** Online orders, gift cards, balance top-ups, invoices and payment links all use that one helper and are direct charges, so the money never passes through Aria. Last round's invoice payments passed through Aria's balance on the way; that is gone. With no account, online orders are paid at the shop, and gift cards and top-ups say card payment is not set up.
3. **Refunds.** There were none in the code. Settings, Payments now lists online orders, gift cards and top-ups from the last 90 days, with a refund. The money goes back from the account that took it, Aria's included. For a gift card or top-up, only what is unspent goes back, and it is taken off the card or balance first.
4. **Messages from Stripe.** New address `/api/webhooks/stripe-connect`. The signature is checked, the account must be that shop's, practice payments are ignored on the live site, the amount must be exact, and each counts once. The two old addresses still confirm payments made on Aria's account.

**Left alone:** Aria's own subscriptions, image credits and reels usage. The old overdue emails ("FINAL NOTICE", "may be escalated") wait for the founder.

**Two faults fixed on the way**
- A top-up that failed to save answered "fine" to Stripe, so it was never sent again and the customer's money could be lost. It now asks Stripe to send it again.
- An online order was marked paid without comparing the amount.

**No database change.** Progress and refunds are in an `agent_settings` document, `shop_stripe`.

**To switch on (the founder, in Stripe).** Until this is done, no shop can take a card online, Sip included.
1. Turn on Connect.
2. Add `https://www.ariaos.site/api/webhooks/stripe-connect` as a webhook for **connected accounts**, with `payment_intent.succeeded`, `account.updated` and `account.application.deauthorized`. Save its secret as `STRIPE_CONNECT_WEBHOOK_SECRET`.
3. Optional: `STRIPE_CONNECT_CLIENT_ID`, so Disconnect also removes Aria's access at Stripe. Without it the owner is told how.

Keep `STRIPE_WEBHOOK_SECRET_ORDERS` and `STRIPE_WEBHOOK_SECRET_PRELOAD` for older payments.

**What I relied on in Stripe's documentation** (read 1 Jan 2027, copies dated 28 to 31 Dec 2026)
| Page | Used for |
|---|---|
| connect/standard-accounts | "Standard" is now a legacy name; new platforms are pointed to Accounts v2, or v1 with controller properties. Set-up links work once and end in minutes. Coming back does not mean finished: ask for `details_submitted` and `charges_enabled` |
| connect/migrate-to-controller-properties | The four settings equal to Standard: the shop pays Stripe's fees, Stripe carries losses and ID checks, full Stripe login. Used because this repo's Stripe library (16.12) has no types for Accounts v2 |
| connect/direct-charges | Payment, card form and refund are all made as the shop's account |
| connect/webhooks | Connected accounts need their own endpoint and secret; `account` names the shop; a live address also gets practice events |
| connect/oauth-reference | Removing access needs the client id, and Stripe can refuse it for some accounts |

**Not done**
- A refund made inside Stripe itself is not read back, so a gift card refunded there still works in Aria.
- Invoices and payment links are refunded in the shop's own Stripe, not on this list.
- A shop that already has Stripe goes through Stripe's set-up page; linking an existing account by OAuth is not built.
- Rejecting a paid online order does not refund it by itself. It never did.
- A phone with an old copy of the menu open cannot load the card form. The order is saved and says not paid.

**Proof:** full suite 9,891 green, types clean. Ten deliberate breaks: nine turned a test red at once; the one for an id written by hand did not, so that test was made stronger and then it did. Opened in the pretend shop: the settings page at 384 and 1280 (not connected), the refund list at 384 with one made-up order, the gift page at 384 (gift cards off). Not proved: anything against real Stripe, the connected and needs-more-details cards on screen, and the cart or checkout on screen.

## Fifth round (1 Jan 2027)

This replaces the fourth round's "Rejecting a paid online order does not refund it" and, for orders, "A refund made inside Stripe itself is not read back".

**Done**
1. **Rejecting or cancelling a paid order.** On both order screens the confirm step says "Reject and refund $X" and does both, once. Nothing is ever refunded without a person pressing. If the refund fails, is over the shop's refund limit, or was not asked for, the order says "Refund still owed: $X" with a button. It also shows in Needs you on the Team page and in Waiting on you, where Approve sends the money. Not now cannot clear it. It goes only when the money has gone back.
2. **Paid after it was called off.** The order used to come back to life as accepted. It now stays off, the kitchen hears nothing, and the money is owed.
3. **Refunds made inside Stripe.** The signed message makes Aria read that payment's refunds from Stripe and match them to the order. Each is taken off sales once, by Stripe's own refund id. Part refunds count, and Aria then sends only the rest. A refund that later fails is owed again.
4. **No Stripe account.** Checkout says "Pay at the shop". If an older page still asks for a card, the order is placed anyway and says "Pay at the shop. Nothing was taken from your card."

**For the founder, in Stripe:** add `refund.created`, `refund.updated` and `refund.failed` to both webhooks, the connected-accounts one and the older orders one.

**No database change.** Stripe page read: docs.stripe.com/refunds (copy dated 31 Dec 2026).

**Not done**
- A gift card or top-up refunded inside Stripe is not read back.
- An order already part refunded at the till cannot be refunded from Aria. It stays as owed, with a note to use Stripe.
- A refund owed for more than 90 days leaves Needs you. It stays in Waiting on you or Decisions.

**Proof:** full suite green, types clean. Nine deliberate breaks: seven turned a test red at once; two did not, so those tests were made stronger and then did. The confirm step was opened in the pretend shop on the till's order screen at 384 and the dashboard's at 1280. Not proved: real Stripe, and on screen the owed line, the Needs you row and the "Pay at the shop" page.
