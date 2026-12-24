# RUN-EXTERNAL-LINKS: every page a customer, supplier or staff member reaches by link

Branch `external-links`, from `e88a7eab`. Ten commits, one per page group plus this log. Not pushed.

## One screen

- Every page group below was opened on a phone (384px) and pressed through to its main job against the pretend database, and the saved row was read back. The main public pages were also opened at 820px and with the phone set to dark.
- The faults that lost work or money: the "Paid" screen of scan-and-go never appeared; an invalid phone number became a member nobody could reach; the texts and emails switches in the customer account saved nothing; a sold-out item could be put in a basket and was refused at the end; a card order placed but not paid was ordered a second time on retry; the privacy policy and the terms could not be read at all.
- Not done here: the four known decisions, and the list under "Parked". Nothing needs a database change.

## The table

| Page | Main job done | Faults fixed |
|---|---|---|
| `/menu/[slug]`, `/menu/[slug]/[menu_key]` | yes, order placed and saved | sold out shown for counted items with none left; shop name and logo; "Chef's pick" on an item the page chose; coffee cup on every item without a picture; café words in a bottle shop; diet filters only where the owner marked items; view-order bar; back button closes the item; details kept through sign-in; unpaid card order is paid again, not ordered twice; weekend and holiday surcharge notice missing on second menus |
| `/menu/[slug]/order/…` tracker | yes, follows the shop's status | a delivery was told to pick up; delivery fee row; "Made fresh" in a shop |
| `/store/[slug]` | yes, order saved | photos were read and never shown; search; order sheet; a failed load said "not open"; 200 item limit raised to 1000 |
| `/[slug]` home, menu, search, item, cart, history, offers, scan, locations | yes | active tab unreadable; dead scan icon; no way to the basket; basket count; "Book a table" with bookings off; "Reorder"; sign-in returns to the page it came from; an address with no shop showed tabs and a button leading back to the same error |
| `/[slug]` rewards, wallet, account, notifications | yes, join, redeem code, switches saved | first name was not saved ("Member" on kitchen orders); texts and emails switches; wallet buttons opened raw code; loyalty card shown with no programme |
| `/loyalty/[id]`, `/signin`, `/set-pin`, `/wallet` | yes, join (`/signin` and `/set-pin`: opened, PIN not entered) | invalid phone became a member; faint words; failure is not "not available"; the form showed where joining was off; "invite token" wording |
| `/book/[slug]`, `/[slug]/booking`, manage, cancel | yes, book, move, cancel | back left the page; largest group per service; a lost connection said "not found"; pending shown in red; past bookings; right words |
| `/invoice`, `/quote`, `/receipt`, `/track`, `/shared`, `/share` | yes, read, accept, print | faint words; "Sent" to the person who owes; "ABN: N/A"; save or print; time zone; a stranger was offered the dashboard |
| `/kiosk/[id]`, tablet, pickup screen | stops at sign-in (known decision) | no reset between customers; items without a category unreachable; minimum choices; quantities; shop name |
| `/in-store/[id]`, cart, welcome | yes, scan, pay, code shown | "Paid" never appeared; basket lost on leaving; points number; type a barcode; off-sale items; unfinished words in the suggestions; "stream_failed" |
| `/inventory/[slug]` | yes, sign in, count, waste, adjust, receive | quantities could not be typed; the expected number gave the count away; 13 tools with no screen looked live; the real reason for a refused sign-in; words under the bottom bar; faint "No PIN" |
| `/community/…` | yes, follow, comment | sign-up wall in front of a shared link; "a liquor in Melbourne"; faint small text; offered rewards at a shop with none |
| Website chat (script on the shop's own site) | yes, question answered, dietary question refused | 13px box made an iPhone zoom; small buttons; white words on a pale colour; a message that did not send was lost |
| `/privacy`, `/terms` | yes, readable | dark words on a near-black page |
| data deletion, security, pricing, about, demo, download, contact, offline | opened | faint words; owner's button on `/security` |
| `/display/[slug]` | opened | none. A wrong address plays the film without a name, on purpose |
| unsubscribe link in emails | read, not pressed | none (words fixed in EXTERNAL-1) |
| `/jobs/…`, `/join/[token]` | bad links only | none (built and tested in TEAM-3) |
| gift cards | no public page exists | the only gift card pages are the owner's and the till's |

Also tried: closed all day, a shop with nothing in it, a 4 to 6 second connection, and a wrong address on every page. There is no dark version of these pages; each keeps its own colours when the phone is dark, and all stay readable.

Pictures: `/home/claude/reports/external/`.

## Checks

- Browser flows (`flows.mjs`): menu, liquor, store, app, kiosk, pickup, book, bookliquor, loyalty, documents, instore, community, chat and stock all pass. The stock flow failed on slow first loads until it was made to wait for the server's answer.
- Breaking the fix turns a test red: stock status, name sent, option swap, shop words, surcharge notice, consent saved, invalid phone, paid check, off-sale scan, chat text size, pale colour, community pages, rewards offer, dead stock tools, legal pages, missing shop, booking back button.
- Most tests in `src/lib/public/external-links.test.ts` read the page's code; the browser flows are the proof of behaviour.
- A false pass was found and fixed: the chat flow first counted "did not send" as an answer.
- Gates on the finished branch: `tsc` 0 errors; canon rail (against main) pass; eslint 0 errors on changed files; full `vitest` 7,824 of 7,827. Of the three red ones, two were this branch (the order of a column list on the two menu pages) and are fixed and re-run; the third, `src/lib/aria/jobs/run-job.test.ts`, fails the same way on the starting commit `e88a7eab`, and this branch does not touch that code. `npm run build` was not run here (box rule) and nothing was pushed.

## Parked, for the founder

Known and left: kiosk orders without sign-in, ordering while closed, when unpaid online orders cancel, staff names on the stock app sign-in.

1. If the card step fails while an order is being placed, a pending order is left with its stock taken. Same question as unpaid orders.
2. An invoice page has no bank details, so a customer can pay only if the notes say how.
3. The quote page says acceptance is legally sufficient. Nobody has checked that claim.
4. Online alcohol sales may need a licence number and an under-18 notice on the page. Needs a legal check; not verified here.
5. "Show online" is off for every product and no page reads it, so it cannot hide anything yet.
6. 13 stock app tools have no screen. They are hidden, not removed.
7. Joining rewards switches marketing consent on by itself.
8. Aria's own marketing pages still use the old purple.

Settings by name only: `INV_STAFF_SECRET` (the stock app sign-in needs it), `KIOSK_SESSION_SECRET`, `GOOGLE_WALLET_*` for Google Wallet; Apple Wallet needs a signed pass.

Cost: no model call added or changed, +$0.0000/business/day.

## How to repeat it

    INV_STAFF_SECRET=stub-inventory-secret-000000000000 STRIPE_SECRET_KEY=sk_test_stub TURBO=1 APP_PORT=3799 FAKE_PORT=54799 bash scripts/phone-pass/start.sh
    node scripts/external/look.mjs --shop liquor --w 384 --text /menu/sip-test      # picture, sideways scroll, faint words, small targets
    node scripts/external/flows.mjs menu store chat                                 # the main job, with real presses, and the saved row
