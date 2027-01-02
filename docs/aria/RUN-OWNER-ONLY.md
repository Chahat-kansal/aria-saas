# RUN — OWNER-ONLY (M91, second part), 3 Jan 2027

**Live 3 Jan 2027 with the founder's yes. No database change.** The founder chose: connecting accounts and customer credit are the owner's; gift cards and menu prices stay with managers.

## What changed
- **Connecting an outside account:** Square, Shopify, Lightspeed, Kounta, Xero and Slack. A manager is sent back to the Integrations page with "Connection failed: only the owner can connect accounts". Returning from Square or the bank link asks too.
- **Delivery apps:** only the owner adds one, or changes which account it is, its status or its commission. A manager can still switch accept, print and menu updates.
- **Prepaid credit settings:** on or off, amounts and the bonus.
- Already the owner's: Stripe, the newer Connections page, disconnecting, and social accounts.

## Correction to what was said before
A manager could never add money to a customer's balance. Customers load it by card. What a manager could change was the bonus, which is free credit on each load. Taking a prepaid payment at the till is unchanged.

## Checked
- `src/lib/access/owner-only.test.ts`, 8 tests through the real routes. With the rule taken out, 7 fail. The eighth is Kounta: it is not switched on, so everyone is turned away before the new line. Read by hand.
- `npm run check:walls`: a manager loses 5 actions and gains none. Nobody else gets in, batch nine included.

## Not done
- A manager can still press "sync now" and import products from an account already connected.
- The buttons still show for a manager; they are told when they press.
- Not tried with a real manager login.

## Found on the way: the live site stalled from 1:54 am, 3 Jan
Two production tests (`test` in e2e.yml) ran at once after two go-lives 12 minutes apart. STALL-2 made the other two suites take turns and missed this one. Now a newer run replaces the older. The push suites of two different commits can still overlap with it.
