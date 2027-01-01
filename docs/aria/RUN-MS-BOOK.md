# MS-BOOK: customer accounts (M103), booking deposits (M198), waitlist (M199)
Branch ms-book, from live main a3c4e259. Not pushed. No DDL run, no text, email or payment sent. No LLM call.

## Done
- **M103.** The till shows "On account" for a customer the owner allowed. The ledger is the table that was already there, `pos_customer_transactions`, and was never written. Over the limit asks a manager's PIN. With no signal the till uses the last balance it knows, says how old it is, and counts its own unsent sales. The server never refuses such a sale: it writes it down and tells the owner once. Payments, credit notes, corrections with a reason, statements by email, overdue in Needs you. A payment is never a sale; cash goes through the drawer; card payments are named on the close page. A void or refund takes the charge off again.
- **M198.** Off, every booking, or groups over N; an amount each; hours for the refund. The guest reads the rule first and agrees to that exact amount. Direct charge on the shop's own Stripe through `lib/payments/pay.ts`. Only the signed webhook confirms the booking: exact amount, once. The deposit has a code (BD-…) and is spent at the till like a gift card. Refunds wait in Needs you unless the owner switched automatic on. Missed bookings show as a number and dates.
- **M199.** Join from the booking page when a time is taken, or at the door. An offer for a booking really holds the table (a pending booking made by the same database step as every other). Ask me first is the default. Guests see their place, never a time.

## What was taken from other products (help pages read 1 Jan 2027; no pictures)
- Lightspeed Retail credit accounts: limit, outstanding and overdue at the top; a statement button on the account; limit changes need a permission.
- Toast Tables: a slot is held while the guest pays; the guest is told about the refund before cancelling; the deposit is a payment on the full bill; waitlist fields (name, people, mobile) and one notify button. Not taken: the quoted waiting time.
- ResDiary: per person, and only above a number of covers.

## Found
- The old accounts page was dead: its list never carried a balance, and its charge, payment and statement buttons called addresses that did not exist.
- Anyone who could edit a customer could set the limit or balance through `/api/pos/customers`. Both are now refused there.
- A customer's page showed what they owe as "Store credit". Fixed.
- `no_show_score` is read in two places and written nowhere, so "No-show risk %" never showed. It is replaced by the count.

## Decisions taken
- Accounts settings, deposits and the waitlist are documents in `agent_settings`, like the shop's Stripe record. No new table was needed.
- An unpaid booking holds its table 32 minutes. Stripe's page cannot be shorter than 30 minutes (its docs for Checkout Sessions, `expires_at`, read 1 Jan 2027). "I do not want this booking" closes that page and frees the table at once. A guest who only closes the browser cannot be seen, so that table waits the 32 minutes.
- A kept deposit counts on the day the booking was called off or marked as a no-show. It is worked out from the deposit each time, so one sent back later leaves the line. GST on it is not guessed: Made today says "At most" and to ask the accountant.
- Goods put on account cannot be refunded in cash or as a credit note. A customer with account lines cannot be folded into another.
- By itself, Aria texts nobody about another day between 9 pm and 8 am.
- A new cron, every 5 minutes: `/api/cron/waitlist`.

## Second round (same day)
- On account on `/pos/mobile`, by the same function as the main till, and as one share of a split bill. Only that share is owed.
- "Kept deposits" is its own line in Made today and in the day's closing report. Never in sales or the register's count.
- A deposit refunded inside Stripe is read back; one that had already come off a bill is put in front of the owner. A refund of Aria's that fails later is owed again.
- On a phone, opening an account now brings it to the top; it opened under the whole list.
- Every picture at 384 was looked at.

## Draft database change (not run)
`32_account_ledger_lock.sql`: nobody, the owner's own login included, can change or delete an account line. Until then only Aria's code keeps to that.

## Proof
Unit tests for all three, with breaks that turned them red: charge id, cash in the drawer, overrun told, deposit amount, deposit spent twice, late cancel, ask mode, lapsed hold. Till replay against origin/main, old till and the new till in docket, counter and tiles, with four new scenarios. `scripts/phone-pass/book-flow.mjs` in a real browser on the pretend database, 384 and 1280 wide, on a development server.

## Not done
- In a split bill a share with a tip cannot go on account.
- On the phone till, the owner is told of a sale over the limit made with no signal, as on the main till; a manager's OK is not kept for a sale that is sent later.
- No production build.

## A person must check
- A real deposit end to end with a connected test Stripe account: pay, cancel, refund, off the bill. The tests use a pretend Stripe.
- A real text, and an emailed statement.
