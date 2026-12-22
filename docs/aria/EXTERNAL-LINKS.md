# External links: every page opened outside the dashboard and the till

Sprint EXTERNAL-1, 23 Dec 2026. Branch `external-1`. "Before" is the live site on 23 Dec, opened read-only at 384px (test business `sip-ff5055`), plus every column and value written compared with the live schema. "After" is this branch, rendered at 384px with stand-in data. Nothing was ordered, booked, paid or sent.

Words used: **works**, **fixed** (was wrong, now right on this branch), **open** (still short; see the last section). `[slug]` is the business address, for Sip `sip-ff5055`. All addresses start `https://www.ariaos.site`.

The owner finds nearly all of these in one place now: **Dashboard, Share, "All your links"** (`src/app/dashboard/share/page.tsx`, list in `src/lib/public/all-links.ts:33`), each with copy, a QR code where it is worth printing, and what to switch on when a link would open on "not available".

## Customers

| Link | Who opens it, sign-in | Reads / writes | Before | After | Where in the code |
|---|---|---|---|---|---|
| `/menu/[slug]` menu and ordering | anyone; phone code to order | products, menus, hours / `pos_online_orders`, sale, Stripe | open to abuse: a line of -1 took money off the card charge; names and option prices came from the browser; ordering "off" was not checked by the server; no delivery address saved; no title or preview | **fixed**; sold out refused by name; closed notice; price never above the one shown | `src/lib/ordering/verify-order.ts:53`, `src/app/api/public/place-order/[business_id]/route.ts:122` |
| `/menu/[slug]/order/[number]` order tracker | the customer | order / none | options and ready time wrong | **fixed** | `src/app/menu/[slug]/order/[orderNumber]/` |
| `/store/[slug]` online store | anyone; phone code to order | settings, products, hours / same order route | Sip's link said "not available": it only opened on a separate address nobody had typed | **fixed**: opens on the business address too; deleted items hidden | `src/app/api/public/store/[slug]/route.ts:29` |
| `/[slug]` customer page | anyone | business, products, post, rewards | generic title; bookings card shown when bookings are off; made-up "4 min" | **fixed** | `src/app/[slug]/page.tsx`, `layout.tsx` |
| `/[slug]/menu`, `/search`, `/item/[id]` | anyone | products, options | menu stopped at 50 items (Sip has 74); switched-off items in search; every photo loaded at once (about 60 files, 13 MB) | **fixed**: all items; 14 pictures on first view | `src/app/[slug]/menu/CxMenuClient.tsx` |
| `/[slug]/cart` | signed-in customer | cart / same order route | same order faults | **fixed** | `src/app/[slug]/cart/CartClient.tsx` |
| `/[slug]/wallet`, `/rewards`, `/history`, `/account`, `/onboarding` | phone code | customer, points | a top-up link that led nowhere; favourites failed silently | **fixed** | `src/app/[slug]/wallet/` |
| `/[slug]/offers` | anyone | offers, reward rules | "Earn 0 pts" | **fixed** (by TILL-FIX-1, merged here) | `src/app/api/public/cx/[slug]/reward-rules/route.ts` |
| `/[slug]/locations` | anyone | outlets, hours | hours in the server's time zone | **fixed** | `src/app/[slug]/locations/` |
| `/loyalty/[id]`, `/signin`, `/loyalty/wallet` | anyone / phone code | loyalty | a points check by phone number showed someone's balance with no code | **fixed**: asks for the code | `src/app/loyalty/` |
| `/book/[slug]` | anyone | services, tables, hours, bookings / `bookings` | past times today, closed days and taken tables could be booked; the page said "email sent" when it was not; guest reply carried private staff notes and no-show score | **fixed**; closed days say so | `src/lib/booking/availability.ts:55`, `src/app/api/bookings/public/route.ts:179` |
| `/book/[slug]/manage?token=`, `/book/cancel/[token]` | link in the email | one booking / the same | moving a booking checked nothing | **fixed**, same rules as a new one | `src/app/api/bookings/public/route.ts:300` |
| `/community`, `/community/[slug]`, `/community/posts/[id]`, `/community/reels` | anyone, nickname | posts, follows | the owner's Aria button showed to customers; no share button; unknown rating shown as a score; no previews | **fixed**; reels share opens the shop's page | `src/app/community/[slug]/page.tsx`, `src/lib/ui/floating-aria-visibility.ts` |
| Website chat (script on the owner's own site) | the site's visitors | widget settings / inbox thread, bookings | "Connection error" on every site but ours: the browser refused the answer; six of the owner's switches were never saved | **fixed**: tested from another site in a real browser: allowed site opens and may read, any other site is refused | `src/lib/widget/origin.ts:13`, `src/app/api/public/widget/` |
| `/in-store/[id]` in-store chat (poster QR) | anyone with a live code | products, chat | an old code said "scan the code" for ever | **fixed**: says the code has expired | `src/app/api/public/instore/session/route.ts:42` |

## Documents

| Link | Sign-in | Before | After | Where |
|---|---|---|---|---|
| `/invoice/[id]?t=` | secret in the link | **could not be read**: venue, customer, every line and the total were near-white on white. "I have paid" was refused by the database and said "received"; opened invoices never marked opened | **fixed**: readable; saved; owner sees it and can press Mark paid; owner can copy the link | `src/app/invoice/[id]/page.tsx:144`, `src/app/api/invoices/public/[id]/route.ts` |
| `/quote/[token]` | secret in the link | a declined quote looked open; two presses accepted twice | **fixed** | `src/app/quote/[token]/` |
| `/receipt/[sale]?t=` | secret in the link | refunds and unpaid orders said PAID; time in the wrong zone; options missing | **fixed** | `src/app/receipt/[sale_id]/page.tsx` |
| `/track/[number]` parcel | none | "not found" when a number was saved twice; no limit on lookups | **fixed** | `src/app/api/track/[tracking_number]/route.ts` |
| `/shared/[token]` shared dashboard | secret in the link | takings counted at most 1,000 sales | **fixed** | `src/app/shared/[token]/page.tsx` |
| `/share/[token]`, `/share/v/[token]`, `/share/output/[token]` shared answers and files | secret in the link | blank or bare on a bad link | **fixed** message; titles; hidden from search engines | `src/app/share/` |
| Unsubscribe (in marketing email) | signed link | said "you're unsubscribed" even if the save failed; a bad link showed raw code | **fixed** | `src/app/api/webhooks/email-unsubscribe/route.ts` |
| `/print/...` purchase orders | owner | named aria.com.au, not our site | **fixed** | `src/app/print/purchase-order/[id]/page.tsx` |

## Staff and screens

| Link | Sign-in | Before | After | Where |
|---|---|---|---|---|
| `/inventory/[slug]` staff inventory app | staff PIN | no link to it anywhere in the dashboard; a delivery line from another order (any business) could be changed; failed saves said "received" | **fixed** | `src/app/api/inventory/app/[slug]/receive/route.ts:89` |
| `/staff/login`, `/staff/accept-invite` | invite | works, right address | **works** (TEAM-1 owns the inside) | `src/app/api/staff/invite/resend/route.ts` |
| `/staff-portal` | email code | opens; second, unused portal | **works**, see TEAM-1 | `src/app/staff-portal/page.tsx` |
| `/owner/[slug]` phone app | owner | works | **works**, now listed | `src/app/owner/` |
| `/pickup-display/[outlet]` | none | always empty, and page errors | **fixed**: preparing and ready; first names only; says when offline | `src/app/api/public/pickup-display/[outlet_id]/route.ts:40` |
| `/kiosk/[outlet]` self-order | none to browse | blank; then no size or milk choices, and item names invisible | menu, choices and basket **fixed**; **open**: placing the order needs a customer signed in on that device | `src/app/kiosk/[outlet_id]/page.tsx` |
| `/kiosk-tablet/[id]` | tablet key | a changed key gave no reason | **fixed** | `src/app/kiosk-tablet/[business_id]/page.tsx` |
| `/display/[slug]` ambient screen | none | works, no link | **works**, now listed | `src/app/display/[slug]/page.tsx` |
| `/pos/display`, `/pos/kds` | till login | read in code only | not opened: needs a till login | `src/app/pos/display`, `src/app/pos/kds` |

## Aria's own pages

| Link | Before | After |
|---|---|---|
| `/`, `/about`, `/demo`, `/download`, `/privacy`, `/terms`, `/security`, `/vs/...` | works | **works**; previews and sitemap use the www address |
| `/pricing`, `/contact`, `/login`, `/signup`, `/forgot-password` | all had the same tab title | **fixed**. `/login?redirectTo=` could also send a signed-in owner to another website; **fixed** (`src/middleware.ts:318`, `src/lib/auth/strong-auth.ts:117`) |
| `/data-deletion` | told people (and Meta) to use an old vercel.app address | **fixed** |
| Status page | there is none | **open**, not built |
| Reviews | the review link goes to Google; no page of ours | **works** |

## Where the dashboard shows a link

| Place | Before | After |
|---|---|---|
| Share | two links, address without www | www, plus the full list with copy and QR |
| Online ordering (`/dashboard/pos/online`) and `/pos/online` | QR picture made by an outside website; store link went to `/shop/`, which does not exist | QR drawn here; `/store/`; one on/off switch for both screens |
| Bookings | right address, copy | unchanged |
| Website chat | two different codes, one on an address that breaks it | one code, www |
| Invoices, quotes | quotes had copy; invoices had none | both have copy |
| In-store | right, five-day code | www |
| Parcel tracking, Community profile | open the page | unchanged, right |

## Speed (live site, 23 Dec)

First answer from the server 0.26 to 0.92 s on every page above, except the first visit to `/[slug]` after a quiet spell: 2.3 s. The weight was the photos: see `/[slug]/menu`. The photos themselves are stored full size with no caching (`private, no-cache`), up to 0.39 MB each: smaller copies and a cache time would help most next.

## Still open

1. **Kiosk orders** need a customer's phone sign-in on the shared tablet. Letting a venue's own tablet place orders is a decision about who may order.
2. **Ordering while closed** is allowed with a notice.
3. **Booking hours and opening hours can differ.** Closed days now win. Times do not: Sip opens at 9, its bookings start at 7.
4. The invoice email does not carry the invoice link, and receipt emails do not carry the receipt link: message wording.
5. `show_online` on products is not read by any page.
6. Staff first names show on the public inventory sign-in page.
7. Photo sizes and caching, above. No status page.
