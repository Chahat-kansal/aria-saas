# RUN-MS-BRAND — the shop's own logo and name (M82-2, M85-2, M87-2, M55) — 26 Dec 2026

**In one breath:** an owner can now add, crop and remove a logo in Settings, and it shows wherever a customer looks. Where our name stood in front of a customer, the shop's name stands now. "Ask Aria about this" is on products, customers, suppliers, sales and report rows. No database change. No LLM call: +$0.0000/business/day.

## The four claims, checked
| claim | true? |
|---|---|
| Nothing saves a logo; "Add your logo" goes to a page with no logo field | Yes. No code wrote `businesses.logo_url`; about 30 pages read it |
| Customer screen and receipt show Aria's name | Yes: screen in 7 places, plus the beer can and wine bottle drawings; receipt when the shop's name had not loaded |
| Loyalty name falls back to "Aria Rewards", also in the code text and email | Worse: the name an owner typed (in either of two places) was read by no customer page or message |
| "Ask Aria about this" only on the staff page | Yes |

## Done
- **Logo (M82-2).** Settings, first tab. PNG, JPG or WebP up to 5 MB. Starting position comes from the picture's shape: a filled square goes to the edges, anything else is set in so a circle cuts nothing; a white logo with nothing behind it goes on black. Drag, arrow keys, size, background, and a live view of the printed version. Two files in the bucket product photos use: 512 square PNG, and a black and white copy cut to the mark (at most 360 x 160). Ink is what differs from the background, so white words on a green tile print as words. Owner only; a till user sees it and cannot change it.
- **Where it shows.** Till receipt, receipt designs with an empty picture box, printed designs, thermal printer (1.5 s limit, then without), emailed receipt, receipt link, customer screen, kiosk, pickup screen, booking, order tracking, quote, new-starter paperwork, loyalty pages, staff app (top of More), share previews. Pages that already read the logo now have one. No logo: the name in type; a picture that will not load is taken away, not left as an empty box.
- **Shared links with no logo** showed Aria's advert; now a card with the shop's name.
- **Customer app kept on a phone** was called "Aria OS" and opened the owner's login. Now the shop's name, icon and address.
- **Our name out (M85-2).** Customer screen, can and bottle, receipt, and the sender of order-ready, order-accepted, reprinted receipt, community digest, and any offer sent without naming a sender. Wording otherwise unchanged.
- **Loyalty name (M87-2).** One answer: the loyalty page's name, else the till's, else the shop's name and "Rewards". On both loyalty pages, their share preview, the phone wallet pass, and the code text and email. Signing in on the page for every shop uses the one shop a person belongs to.
- **Ask Aria about this (M55).** Product, customer (till and marketing), supplier, sale, and every row of the sales, stock, cashier, commission, advanced and till closure reports. A line with no record behind it is named in words. Nothing is sent until the owner sends.
- **Found on the way and fixed:** a named record was dropped when the question had a file with it.

## Other places a customer sees "Aria" — left, with the reason
- "Powered by Aria" lines: stay.
- Shop assistant screen, "Ask Aria a question" in store, and website chat: the assistant's name, which the owner can set; it starts as "Aria". A founder choice.
- `/loyalty` (one login for every shop) and `/community`: Aria's own pages across shops. "Follow on Aria" on the shop's page points there.
- Emails Ask Aria sends for an owner come from "Aria" (`message-draft.ts`, `aria-tools.ts`): the sender is part of what the owner approved, so it is not changed here.
- Not customers: supplier orders and staff emails (roster, invitation, login link) also come from "Aria"; the staff login page says "Aria staff app" because it does not know the shop yet.

## Not done
- Merged with ms-till: its one thermal receipt (`thermal-receipt.ts`, `escpos.ts`) now carries the name and logo. A Star printer gets the name only: its own mode does not read the Epson picture command, and I have not checked Star's.
- Tips, transfers, purchases, actions and BAS reports draw their own tables and have no Ask link.
- No logo step at sign-up: Settings is the one place.
- An old logo file is not deleted when it is replaced: emails already sent point at it.

## Found, not touched
- `api/settings/business` PATCH picks the business from `user_active_business` without checking ownership, then writes with the admin client. `lib/auth/get-bid.ts` says a signed-in user can point that row at any business. It should use `getBid`. Security: needs its own fix soon.

## Deliberate breaks, each turned a test red
Owner check removed · receipt copy under another name · ink by darkness · every logo to the edges · old default counted as chosen · code text with our name · share preview back to our advert · our name back on the customer screen · a sale sent as a mention · a file turn dropping the record: 10 of 10 red.

## Seen working
Production build (exit 0) with the pretend shop, `scripts/phone-pass/brand-flow.mjs`, every check ok: seven public pages with and without a logo, customer screen, settings at 384 and 1280, staff app, receipt link, five record links, report rows, nothing sent, logo removed. Before merging ms-till.

## A person must check
- One real upload on the live site: that the `pos-images` bucket takes a PNG (product photos are WebP; its limits are not in the repo).
- Paper: print one receipt on a real 80 mm printer. The dots are tested, the paper is not.
- Paste a shop link in WhatsApp, and add the customer app to an iPhone home screen.
