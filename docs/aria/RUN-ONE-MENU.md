# RUN — ONE-MENU (26 Dec 2026, founder report: "why's there 2 different kind of menus")

**What was wrong.** A shop had two ordering pages, built months apart: `/<slug>/menu` (the app's tab) and `/menu/<slug>` (the printed QR). "See all", "your usual", the community page and the order page linked to the second. Each had its own cart, look and even its own rules: only the QR page read the menu editor (hidden items, menu prices, section order, badges), and only it took card, PayID, delivery and notes.

**Now.** One menu (`/<slug>/menu`), one cart (`/<slug>/cart`).
- `src/lib/ordering/app-menu.ts`: the active menu applied to home, menu, search and item pages. `place-order` charges the same prices for `source: 'online'` (it did so for `'web'` only).
- The cart has pickup/delivery, card, PayID, an order note, points earned, and a name when none is on file. The item page has a note per item.
- An order waiting to be paid is reopened, never placed twice. The cart is kept until the card is paid.
- `/menu/<slug>` and `/menu/<slug>/<key>` send people to the app menu, so printed codes still work. `?classic` shows the older page (RULE 0). Order tracking stays at `/menu/<slug>/order/<n>`.
- The Stripe window sat under the tab bar and could not scroll on a small phone. Fixed.

**Checked at 390px:** menu, sections, search, empty search, cart, missing name and address, card window, close and pay again (1 order made), PayID, both QR addresses.
**Not checked:** a real card payment (preview has no Stripe key); delivery on a live shop (Sip has it off).
**Known:** changing the cart after starting a card payment makes a new order; the first one stays unpaid and never reaches the kitchen. A cart begun on the older page before today is not carried over.
