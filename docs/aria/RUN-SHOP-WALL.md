# RUN — SHOP-WALL (M81), 2 Jan 2027

**Live 2 Jan 2027 with the founder's yes. No database change.**

Can anyone open another shop? `npm run check:walls` calls every route in the app asking for shop B, as another shop's owner, as a manager shop B removed, and as nobody. It fails when shop B's words come back or one of its rows is changed.

## What it found, on the code that is live
- **Another shop's owner, or a stranger: no way in to private data found.** 39 routes answer them, all meant to. Each has its reason in `scripts/shop-wall/ok.json`.
- **A removed manager with a login: still in, on 106 actions.** Removing someone sets `pos_users.is_active` to false. `userCanUseBusiness`, `verifyBusinessAccess` and Aria's own role check never read it, and 109 files had their own copy that took the open shop from the browser's saved row with no check at all. They could read and change the menu, stock, bookings, reviews and reports.
- Nobody is affected: no staff logins are linked on the live database today (read 2 Jan). The rule on `user_active_business` already stops anyone saving a shop that is not theirs.

## What changed
- Switched-off staff are refused by all of those checks, and on the till's line actions and sales history.
- 82 exact copies of `getBid` are gone and use the one in `src/lib/auth/get-bid.ts`. 14 written differently now check. 13 more were moved over by hand.
- After: 106 to 0. The same 39 public routes still answer.

## Tests
- `src/lib/auth/shop-wall.test.ts`, 4 tests. Two fail on the old code: the removed manager, and any file holding the server key that takes the open shop on trust.
- 10 older test files had a pretend shop with no owner, so the check refused them. They were given one. What they test is unchanged.

## What this does not prove
- 898 of 2,268 calls reached shop B's data as its own owner, so those are the ones really tested. The rest stopped first: scheduled jobs, no data needed, or an input the test could not guess.
- 3 route files would not load in the test: contact, email-unsubscribe, and staff login link (read by hand: only the shop's owner can send one). Pages (not routes) are covered by the file check only.
- 173 more files read the saved row with the person's own key. The live row rules refuse a removed person there. Left alone.
- A switched-off person's till PIN is already refused (read in the code: `verify-pin`, `canopy-pin`). Their staff-app session was not tested here.
- **For M91:** a cashier with their own login passes these checks for most owner routes. What each role may do is a separate decision.
