# RUN — ROLE-WALL (M91), 3 Jan 2027

**Live 3 Jan 2027 with the founder's yes. No database change.**

What may an owner, a manager and a cashier each open with their own login? `npm run check:walls` now also asks as a working manager and as a manager who was changed to cashier.

## What it found, on the code that is live
- Aria only links a login as owner or manager (`api/owner/access`). But changing that person to cashier on the till's staff page leaves the login linked. They could still do **106** things on the owner's pages.
- A working manager could read finance, profit, commission and cashier reports without "View reports". Newer pages already ask for it.
- Nobody is affected today: no staff logins are linked (read 2 Jan).

## The table, as built
| | Owner | Manager | Cashier, supervisor, other |
|---|---|---|---|
| Owner's pages | yes | yes | no (was yes, 106) |
| Sales and profit pages | yes | only with "View reports" | no |
| Money decisions, who has access | yes | no (already so) | no |
| Till and staff app, by PIN | unchanged | unchanged | unchanged |

- One list, `OWNER_PAGE_ROLES` in `src/lib/auth/get-bid.ts`, used by all three checks. `reportsDenied` in `membership.ts` guards 11 routes.
- The cashier report shows the reason when it is refused or cannot be read. It used to show an empty table.

## Checked
- Changed to cashier: 106 to 0. Working manager: loses 7 reads, gains none.
- 6 new tests. With only the role rule taken out, the 4 changed-to-another-role tests fail.

## For the founder, not built
A manager can still: connect Shopify, Square and Lightspeed accounts, issue gift cards, load money onto customer balances, and change menu prices. Owner only, or a switch for each?
- A manager changed to cashier keeps their linked login; it opens nothing of the shop. Cutting the link too is a change to what that screen does.
