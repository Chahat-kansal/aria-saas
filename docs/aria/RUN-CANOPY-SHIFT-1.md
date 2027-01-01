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
