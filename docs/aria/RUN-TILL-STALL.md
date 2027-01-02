# RUN — TILL-STALL, 3 Jan 2027

**Built on branch `till-stall`. Not live. No database change.**

At 1:54 am on 3 Jan the database filled and the live site stalled. What would a cashier have seen?

## Found
- **The main till was fine.** It gives the receipt first and saves in the background.
- **The phone till was not.** It waited for the server with no limit, so the cashier stood at "processing" for up to a minute. The sale was only in memory meanwhile: a page that reloaded, or a phone that died, lost it.
- **"Will sync automatically when connected" was not true.** A kept sale went only when the phone till was opened again or somebody pressed "Sync now".
- **Every sale waited on the plan check.** Up to 18 seconds on a full database, and then the sale was let through anyway. The main till gives up at 20, so it sent the same sale again and again.

## Changed
- The phone till keeps the sale first, sends it, and moves on after 8 seconds. A late yes turns the receipt to "Sale complete".
- Kept sales go by themselves: every 30 seconds while there is no answer, and when the signal comes back. One the server refuses waits 5, 10, 20, then 40 minutes, because it has five tries in all, and does not hold up the others.
- The plan check on a sale, and on opening the till, has 2 seconds. A plan that has run out still stops the sale.
- A sale sent twice is one sale: the key goes with it and the database refuses the second.
- `tests/e2e/05-reports.spec.ts` asks for the heading "Reports" exactly. The page now has "All reports" too.

## Checked
- 7 tests in `src/lib/pos/phone-sale.test.ts`, 3 more in `src/middleware.stall.test.ts`. On the old plan check, two take 18 seconds and fail.
- `scripts/phone-pass/phone-sale-flow.mjs`, 5 steps in a real browser on the pretend shop: normal, no answer, closed and opened again, answered late, and sent by itself. Each sale was on the server once.

## Not done
- When the phone till does not yet know which shop it is (first seconds after opening), a sale still waits with no limit: without the shop it has no key, and a second copy would count twice.
- A sale on a customer's account that is kept goes without the manager's approval, as it already did with no signal. The server decides.
- Not tried on a real phone.
