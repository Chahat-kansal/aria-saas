# RUN — ITEM-STARTS (26 Dec 2026, founder: "Let owner choose")

Sip's options were pre-selected wrongly, and nobody but us could change it: the option screens could not edit "on at the start" on an existing option, and lists are shared, so one edit moved several items.

- **Customer app → What each item starts with** (`/dashboard/customer-app`). Pick an item: the picture, what it opens at, and a warning when that is more than the menu price. For each option: on at the start, extra cost, take off, add.
- A shared list says who else uses it. "Only this item" (the default) gives the item its own copy; "All" changes the list for everyone. Nothing is asked about overrides, which is how Square and Toast do it.
- `PATCH /api/cx-app/starts`. The item is pointed at its copy last, so a failure leaves it as it was. Out-today marks go with the copy. Prices are saved for online and the till together (`bothOptionPrices`).
- `GET /api/cx-app` gained fields only. No schema change, no model calls.

**Checked** with `scripts/phone-pass/item-starts-flow.mjs` at 390 and 1200 px: real page, real save, pretend database; another shop's item is refused.
**Not checked:** signed in on the live site; an order rung up at the till afterwards.

## Data changed for Sip earlier the same day (founder approved)
Nine items got their own lists with the menu's listed ingredients included, and eight cold drinks start on Iced. The old shared lists were kept. Left for the owner: prices of free add-ons, and the Acai Smoothie's starting choices.
