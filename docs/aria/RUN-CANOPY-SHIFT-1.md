# CANOPY-SHIFT-1 (M170, with the first part of M171) — 26 Dec 2026
**Built:** `/canopy` ("Today"): open the business, run it, close it. Engine in `src/lib/canopy/` (each part of the shop is one entry in `PARTS`; a shop gets the parts that fit it), route `/api/canopy/shift`, table draft `ddl-pack/30_canopy_shifts.sql`. Tills are opened and closed by the existing `/api/pos/sessions`, so cash is counted in one place.
**Desktop app:** Today opens first and after each owner unlock; links open their own pane; locking now covers open panes; process sandbox on; controls answer Canopy's own screen only; ten dock apps that showed made-up data open the real page.
**Still sample content in the desktop app:** the desktop icons, the weather and the Xero and App Store windows.
**Not built:** Aria's words inside the day, automatic drafts for tomorrow, staff view of the day, offline. No Windows installer was made or tested; the app was run on Linux.
**Flow:** `scripts/phone-pass/canopy-flow.mjs` (needs `DDL=drafts`).

# CANOPY-OS-1 — 26 Dec 2026
**Built:** `/canopy` is a desktop: window system (`lib/canopy/windows.ts`), app list (`apps.ts`; any Aria page can be kept as an app), themes (`themes.ts`), lock and opening screen, Aria in the dock, staff desktop. The day (above) is the Today window. Art made in Higgsfield, in `public/canopy`.
**Framing rule:** a page may be framed only when the browser says one of our own pages asked (`sec-fetch-*`); everything else is still DENY (`next.config.mjs`, `middleware.ts`).
**Desktop app:** opens `/canopy`; if it can't be reached, the desktop built into the app opens as before. Controls answer the top page at `/canopy` only.
**Left as they are:** the setup tour and morning pop-up don't show inside windows. Team keeps its own light look. Layout, dock, theme and kept apps are remembered per computer.
**The table:** `30_canopy_shifts.sql` applied to production on 26 Dec 2026 after the founder's yes (20261226081209). **Waiting for the founder:** trying it on a preview link before it goes live.

# CANOPY-SHIFT-2 — 26 Dec 2026
**Built** (`lib/canopy/shift-live.ts`, pure rules tested): People says who is late and who is owed a meal break (award limit, 30 minutes' warning); Wages so far and as a share of sales, naming shifts with no pay rate; the closing record gains wages, "Out of the ordinary" (against this shop's own last 28 days, quiet under 7 trading days) and buttons for tomorrow's order and roster. All read only: nothing is ordered, rostered or messaged.
**Next for the shift:** the order and roster prepared by Aria at close, for one yes; staff access and stock counts at opening.

# CANOPY-FIT-1 — 27 Dec 2026 (founder tried it on a phone)
**Fixed:** wide tables become cards in a window that is narrow at any time, and on the till's side of Aria too (Suppliers hid its last columns on a phone, live as well). Rows of tabs wrap on nine pages. Ask Aria's Send is no longer cut off. A window does not ask for the side menu it hides (Stock: 10 requests before, 5 after). Slow, written reads wait for the figures (`lib/query/turn.ts`). The Till design setting is POS settings itself, not a copy. Wages count someone who started before midnight.
**Seen live 26 Dec, 11:01 pm:** `/pos/terminal` stopped at 25 s and `/api/pos/products` at 30 s in the same minute; cause not proved. At 11:03 pm the dashboard's ~25 requests came back together after 5 to 15 s.

# CANOPY-MIRROR-1 — 1 Jan 2027
**Asked:** the owner sees exactly what is on the shop's Canopy, from anywhere. Canopy itself is for computers; phones use ariaos.site.
**Built:** `/dashboard/watch` ("Watch the shop", owner only) shows the shop's Canopy live, open windows included. The shop's computer records changes to the page (rrweb), seals them (AES-GCM, key from `/api/canopy/mirror`, new each day) and sends them over a Supabase Realtime channel. No table, no recording, no paid service. Rules in `lib/canopy/mirror.ts`; sender `use-mirror.ts`; viewer `Watch.tsx`.
**Only while watched:** nothing is sent unless the owner's page says hello every 10 s; it stops within about 35 s of them leaving. The shop shows "Owner is watching". Look → "Let the owner watch" turns it off.
**Hidden:** PIN pads and the lock screen stop the picture; passwords, card, bank and tax numbers are dots. The owner's page can only say hello or ask for the screen again; nothing it sends does anything in the shop.
**Tested:** `scripts/phone-pass/mirror-flow.mjs` (two browsers; an item rung up showed in about 1 s). Real Supabase Realtime carried 12 of 12 made-up messages, four of them full size.
**Not mirrored:** pictures drawn on a canvas (the Shop's 3D view). **Not tested:** a real shop and phone, a weak connection, a whole day of watching.
**Before others use it:** some states ask for written notice to staff (NSW and ACT: 14 days). Check the rule for each shop's state.

# CANOPY-MIRROR-2 — 2 Jan 2027 (founder tried it)
**He found:** his taps worked only on the phone's copy, which then kept loading; the Shop's 3D view and other drawn pictures were missing.
**Now:** the copy is under glass and never reacts by itself. "Use this computer" makes a tap, typing or scrolling happen on the shop's computer (`mirror-act.ts`): it names the thing tapped and the words on it, and the shop refuses if those words changed, if the message is a repeat, or if it is a secret box. Look → "Let the owner use it from there too" turns that off; the shop's bar says "Owner is using this computer". Canvases, picked photos and videos are photographed when they change (`mirror-pics.ts`).
**Also fixed:** the picture ran on the shop's clock, so one slow moment made everything after it late: an item now shows in about 0.2 s in the test, not 1 s. A PIN pad hides only itself, not the whole screen.
**Tested:** `mirror-flow.mjs`: 18 apps compared word for word, 3D view, tapping, typing, scrolling, refusals.
**Can't be done from afar:** typing PINs, unlocking, dragging windows, turning the 3D view, and answering a browser's own yes/no box.

## CANOPY-WAYS-1 (1 Jan 2027) — fit to run a shop on
**Why:** looked at as an owner would: side by side the Till folded into a phone layout with no products; three screens gave three counts of what needs the owner; the desktop was empty; windows piled up; dock icons had no names; Aria stood on window buttons; "Orders" opened purchase orders.
**Built:** an app can say how narrow it still works (`min`, the Till 800) and every move of a window keeps to it, or gives it the whole desktop. Ways of working (`lib/canopy/ways.ts`): Selling, Ordering, Roster, Closing, and the owner's own ("Keep this layout", kept per computer); other windows wait in the dock, nothing is closed. The bare desktop (`Home.tsx`): sales against a usual day up to now (from 2 such days), people, bookings, the top three things with their fix, and the ways. One count (`lib/aria-live/needs.ts`) for badge, desktop, Today and Aria's list; the finds list now also holds the empty shift, what goes out of date and the decisions. Names under dock icons. Aria's corner is beside the dock; on a page she points, then steps back; in Canopy only what belongs to the page or cannot wait (85+) is brought up by itself. Orders opens customer orders; purchase orders are an app of their own.
**Left as it is:** pages and the Till keep their own colours (founder). A calmer look is to be shown as a picture first.

## CANOPY-AIR-1 (1 Jan 2027) — the founder's final design
From his two pictures: "the new canopy design final, not changing any feature or functionality, just design". Two looks, Lilac (the start) and Mint: light glass, side menu, greeting, ask bar, drawn icons, round windows, Aria's mark (`air.tsx`, `themes.ts` `air`, the last part of `canopy.css`). Forest and Ribbons stay as they were. Every computer starts on Lilac once (`Look.v`).
**Not copied from the pictures, because Canopy does not do them:** weather, music, focus timer, CPU and memory. The shop's own sales, people, bookings, kitchen and stock stand in those places.
**Done 2 Jan 2027 (CANOPY-AIR-2, below):** light pages inside windows, in the light looks only.

## CANOPY-AIR-2 (2 Jan 2027): light pages, and room to work

Founder: "yes for the light pages", then with two pictures of his laptop: the screen is too small, it cuts half, the border is too thick, everything must fit in one screen with nothing to scroll.

- `src/lib/ui/page-theme.ts`: one reader for light or dark. In Lilac and Mint a page starts light and a choice made there is kept for Canopy alone (`canopy.pos_theme`, `canopy.aria-theme`). Outside Canopy, and in Forest and Ribbons, nothing changes.
- `src/lib/canopy/relight.ts`: 391 files have colours written straight into them. Inside a light window this reads what is on screen and marks it with light colours. It never runs on the Till or a customer screen; the Till gets a few plain CSS rules.
- His browser gives Canopy about 1280 x 585. Measured there: the page went from about 1262 x 367 to 1280 x 501, and is drawn at 86% so more fits. Home, All apps and Today no longer scroll. Below 720 px of height a page opens filled and the dock waits under the edge.
- The black window in his picture was Settings still loading: the preview server took about 7 seconds to wake (logs 14:33:10 to 14:33:17 UTC). A window now says "Opening Settings" on a light ground until there is something to read.
- Long pages (Settings, Stock) still scroll inside their own window. Charts drawn on a canvas keep their own colours.
- Not checked: real shop data signed in, a real phone.

**On the new design (2 Jan):** joined with CANOPY-AIR-1/2. Aria's character draws only on some frames, so a drawn picture that comes out empty is tried again on the next.

# CANOPY-FRAME-1 — 2 Jan 2027 (founder's screenshot: a grey sad page where the Till should be)
**Cause:** the Till's offline helper (`public/till-sw.js`) gave Canopy's window an answer marked X-Frame-Options DENY, so the browser refused it from the second visit on. Every Canopy test blocked service workers, so none saw it. The helper now marks it SAMEORIGIN for windows only; other sites are still kept out.
**Also:** home on a phone piled its columns on each other; Aria's character covered open pages on a phone; thick scroll bars. All fixed. Test: `scripts/phone-pass/canopy-phone.mjs` (phone size, helper on, offline too).
## CANOPY-AIR-3 (2 Jan 2027): a phone

Founder opened the preview on his phone: cards lay over each other. Cause: `.air-home > div { min-height:0 }`, written for the laptop, was not limited to wide screens, so the single column squashed. Fixed for 900 px and under. The dock now shows all nine buttons across one phone with no scrollbars, its count is whole, and the ways of working are one row that slides. New step in `canopy-flow.mjs` checks four sizes for cards lying over each other; it fails on the old CSS (5 clashes at 412 x 806).

## CANOPY-AIR-4 (2 Jan 2027): the approved polish

Founder's eight points, from the design he approved (artifact GB6HyEZmvQuVRu1CkmBeme). Lilac and Mint only; Forest and Ribbons keep their own home, bar and icons.

- **One switch** (`Ways.tsx`, `fitWays`): Selling, Ordering, Roster and Closing are in the top bar and nowhere else. His own stand beside them; what does not fit waits under the last button, with keep and forget. Below about 1,000 px all of them go under one button.
- **Sales** (`Sales.tsx`, `bars.ts`): Day, Week, Items, the same seven bars. Day is the shop's hours in at most seven equal parts, so it adds up to the total. `week` comes from the days already read; `GET /api/canopy/shift?items=1` reads the items of the day's completed sales, only while Items is on screen. No table or column was added.
- **Needs** (`byArea`): one line for each part of the shop with how many more there are. "Go through them" opens the list "See all" opened.
- **In the shop now:** people, bookings, kitchen and stock in one card, same lines, same apps. The week stays. The big clock left the card; the time is in the bar.
- **Aria** rests on the search bar (`perch`) while the home screen is bare, hops back to her corner when a window opens, and scrolls away with the bar on a phone.
- **Icons:** `owner-phone/icons.tsx` is the phone's own file, byte for byte, so the two can't drift; colours are the phone's pearl set. Eight shapes the phone has none for are drawn in `air.tsx`.
- **Dock** grows under a mouse, never with a finger, and not with reduced motion, "Less" or the dock on the left.
- Joined `preview-canopy` (CANOPY-MIRROR-2) and `main`. The Till and the feature pages were not touched in this change.
- **Checked:** canopy-flow, mirror-flow (18 apps word for word), aria-finds-flow, aria-live-flow and till-flow all pass. Two test fixes: aria-finds clears the pretend roster (after 10:10 someone is late, which rightly comes first); mirror-flow waits up to 15 s for the picture to catch up. mirror-flow needs `ARIA_MASTER_ENCRYPTION_KEY` (any 64 hex) on the test server and `--width 1440`.
- **Not checked:** a real phone, or signed in with the shop's real figures.
- **CANOPY-AIR-5, she goes to the row again:** the founder said she no longer went in and offered help inside apps. The card and ring showed, but she gave up for good when the ring was not drawn 60 ms after the row was found (2 of 6 openings of Team worked; now 6 of 6). She looks again until it is there and in view. Her drop-in start, commented out by mistake in AIR-4, is back. On a page a find isn't about, only the whole name is ringed. aria-finds 9b now checks where she stands, not only the ring.

## CANOPY-AIR-6 — 2 Jan 2027: every app can be read, and Aria's card covers nothing
**Studio** went dark-on-black in the light looks: its colours wait for a web font, so they landed after Canopy had made the page light. `relight.ts` now reads the page again when a style sheet that is not ours lands late, or fails. New test `scripts/phone-pass/canopy-readable.mjs` opens every app and measures all writing against what is really on screen.
**Aria's card** was lined up with the home screen behind an open window, so it sat on the page's buttons ("New booking", "Stocktake"). Over a window it is now small and in her corner; it opens when tapped.
**Joined:** CANOPY-AIR-3, 4 and 5, `main`, CANOPY-MIRROR-2 and CANOPY-FRAME-1.

## CANOPY-TOMORROW-1 (2–3 Jan 2027) — the next day, ready for one yes

- **What it is:** Today has "Get tomorrow ready", and the closed day shows it at the top. What is running low, grouped by supplier, each line with its reason, amount and price; who is on, with the best free people for an empty shift; or, when nobody is rostered, the day as the roster page would draft it. One button that says exactly what it does ("Yes, send 2 orders ($184.50) and put 1 person on").
- **No second opinion:** levels from `par-levels`, sending through `createDraftPO` + `approveAndSendPO`, people through `openShiftRows` + `fillOpenShift` / `reassignShift`, the draft from `draftRosterWeek`, order days from `suppliers/cutoff`. New: `lib/canopy/tomorrow-plan.ts` (pure), `tomorrow.ts` (server), `/api/canopy/tomorrow` (owner only), `components/canopy/Tomorrow.tsx`. No database change.
- **Honest:** an unknown price is said and never added as $0. No email on file: written up to ring through. Something unreadable is named, never shown as "nothing to order". A closed day is skipped.
- **Never twice:** already sent (14 days) or written up (2 days) is not offered. Several devices in the same second: the earliest order stands, the others are cancelled before anything is sent. The same yes again never takes off the person already put on (found by the test).
- **No supplier on a product:** the owner picks once on the page; the order itself is what is remembered (`productSupplierMap` reads order history). Sip Café has 75 products and no supplier on any.
- **Fixed on the way:** the home card said "No reorder levels set" while 73 of 75 products had one (`runningLow` read only the shelf's level; now the product's too). Aria walked onto an open window to point at the list behind it. Her card opened over Gift Cards and Customers because a name matched; in Canopy she now only points at a row on a page the thing is about.
- **Left to Aria:** with auto-roster on and an empty week, one day is not drafted here, because that would stop the week being built.
- **Checked:** `scripts/phone-pass/tomorrow-flow.mjs` (12 steps, with a pretend post office), canopy-flow, mirror-flow, canopy-phone, canopy-readable, aria-finds, aria-live. **Not checked:** a real supplier email, a real shop's data signed in.
- **CANOPY-AIR-6, her character from Settings:** Settings opens in a window of its own, and the pick was only announced inside that window, so the desktop kept the old character until a reload (the Look app was fine). `dress.ts` and `desk.ts` now also listen to the browser's own storage message, so every open window and tab changes at once; the same for "Aria on my screen". canopy-flow has a step for it.
