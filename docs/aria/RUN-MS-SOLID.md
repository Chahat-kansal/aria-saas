# MS-SOLID: sales in one step, queue versions, every sale once, one customer's data, small ones
Branch ms-solid, from live main 7e9c0e746. Not pushed. No DDL run, nothing sent, no live row read or written. No LLM call.

## Done
- **M57.** Draft `34_sale_atomic.sql`: one function saves the sale, its lines and its payments together, once per key. Server only. Used only when `ARIA_SALE_ATOMIC=on`; without it the three writes run as before. The file was run on a real PostgreSQL 16 on this machine (`node scripts/pos/sale-atomic-proof.mjs`): its own proof, the same rows both ways in five cases, two callers at once, a broken line leaving nothing, and the undo.
- **M56a.** Every payment of an ordinary sale carries `line_no`, in the order rung up. The server numbers them, so a sale an old till queued still goes in. The lines of a sale have no such column; they are written in order.
- **M78.** Eight queues write a version: till sales, phone-till sales, table orders, register, stock app, clock taps (and the worker that sends them), food checks, the owner's yes and no. No version = the old shape, sent as before. A version this page does not know stays, is not sent, and says why.
- **M63.** `src/lib/pos/sold-once.test.ts`: the real queues, routes and stock step. No signal, answer lost, sent twice at once, tab closed, two tabs, and the phone till. Money, lines, payments, shelf, drawer: each once. Run for both ways of saving.
- **M92.** `/dashboard/customers/privacy`, from Aria capabilities and from a customer's page. Find, see, copy, remove. Removing is off until `ARIA_PERSON_REMOVAL=on`; it was only ever run on pretend rows. The owner only, the sign-in again, the word REMOVE, and the list must be the one that was shown. Logged before and after with counts only. A test reads the list of live columns, so a new table with a customer in it turns it red.
- **M82.** Every limiter says what it does when its store is down, and the types refuse one that does not. The unused helper (`with-rate-limit.ts`) is gone; nothing named it.
- **M88.** Each read of a secret from the vault leaves one `secret.read` line: which connection, which kind, found or not.
- **M89.** One list, `src/lib/undo/can-undo.ts`, read by the plans, the chat cards, Waiting on you and the phone's decision sheet. What the model says about undo is no longer used.

## Found and fixed
- **Phone till:** a sale rung up while older ones were being sent was written over by the old list and lost.
- **Phone till:** a queued sale the page could not read was dropped. It is kept.
- A bill rung up and paid with no signal wrote its payment a second time when it was sent twice. The number on the payment stops that.
- "Change the low-stock level" said it could be undone, and could not. Now it can. "Draft a roster" said so too; now it says it cannot.
- When the limiter's store did not answer, pages gave an error nobody had chosen.

## What stays when a person is removed, and why
Sales (without the person), money still open either way with the name and contact, unfinished orders, a booking to come, invoices for five years, the do-not-text and do-not-email lists, their own Aria accounts that work in other shops. Said on the page: Square, Stripe, Xero, Google, backups and the till's log are not reached.

## Guidance read (2 Jan 2027, through a reading tool, not word for word)
- OAIC, APP guidelines chapter 11 (3 Oct 2025): destroy or de-identify what is no longer needed, unless a law requires keeping it (11.3, 11.41); backups count (11.39).
- OAIC, chapter 12: answer a request for a copy in about 30 days (12.67); be sure who is asking (12.15); other people's privacy (12.34).
- OAIC, small business: most shops under A$3 million a year are not covered. ATO, record keeping: five years.
- This is not legal advice. Five years for invoices is this build's reading of the ATO page.

## Decisions taken
- Shared phone number: what is tied only to the number is left alone, and the page says so.
- Reading a public page stays open when the limiter's store is down; signing in, sending, saving and spending refuse. Five more now refuse: automatic inbox replies, review requests, community replies by Aria, captions and the artifact workshop. A missing setting still refuses everywhere.

## Proof
- Breaks that turned a test red: the payment number, `already` ignored, the second payment write, a repair refused, the list not compared, a shared number, money open, another shop's rows, a like on another shop's post, a sale queued during a send, no look-up of the key, the version ignored.
- One break did not: taking the shop off the removal write. The list it works from is already this shop's only, and breaking the list's own shop filter does turn red. The write filter is a second lock.
- Till replay against origin/main: the old till, and the new one in docket, counter and tiles, 73 of 73 in each.
- `scripts/phone-pass/person-flow.mjs` at 384 wide on a development server and the pretend shop: find, money open, list, copy, removal, a newer entry on the till and the phone till, Waiting on you. Pictures looked at. The stock app, staff app, food and register messages have unit tests and no picture.

## Not done, not proved
- Removing is many steps, not one database step. It stops at the first failure, says where, and finishes when pressed again.
- After the sale is saved, stock and the drawer's totals are still separate writes, as before.
- Table orders and food checks that are torn (not just newer) stay on the device with no message.
- No production build. The live triggers on the sale tables were not read; the draft says how to look.

## A person must check
- Before running 34: the two questions at its top. After: its notice "34 is right".
- Founder: when to switch on `ARIA_SALE_ATOMIC` and `ARIA_PERSON_REMOVAL`.
