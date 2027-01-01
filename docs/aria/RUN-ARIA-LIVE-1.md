# RUN — ARIA-LIVE-1 (1 Jan 2027, Claude in chat, private preview)

**Asked for:** build the "Aria comes alive" demo into the app exactly as shown, make it a main part of Aria OS and the
assistant in Canopy, take the wizard in the founder's Dribbble video as the design bar, and let the owner change the character in Settings.

**Built**
- `/today`: three real jobs (stock, an empty shift, short-dated stock), decisions waiting, today by hour, Aria's memory with a real
  forget, ten switches on real settings, and a practice day that saves nothing (`?practice=1`).
- The assistant on every dashboard page: ask, hand over a background job, answer a decision. She stands on the page and can be sent off.
- Twelve characters: six sculpted people (wizard, captain, chef, barista, detective, astronaut) and six playful ones.
  Chosen on `/today` or in Settings, kept on the device. The people are original, made by `scripts/aria-live/sculpt.py`
  (about 0.5 to 0.7 MB each, fetched only when picked). If one cannot load, the puppy stays.

**Decisions**
- No new table or column. The character is kept per device, not per business.
- An order goes out by email only when the supplier has an address and email is set up; otherwise it stays a draft and says to ring.
- Gift cards are not a switch: `gift_card_settings.enabled` is not read anywhere, so the switch would have done nothing.
- `src/lib/inventory/buying.ts`: two functions exported, nothing changed in them.

**Checked:** see `scripts/phone-pass/aria-live-flow.mjs` (real pages and routes, pretend database), unit tests in `src/lib/aria-live`.

**Not done:** not tried on a real phone. Nothing sent to a real supplier.

**Canopy** (branch `preview-aria-live-canopy`, which carries `preview-canopy` and this work together): Aria is the assistant on the desktop.
The orb opens her; "open stock" opens the app; she stands on the dock and the windows; the picker is also in Look. She is off the screen for
staff, on the lock screen, on a slow computer, and whenever the Till is in front, because a test showed her catching a click meant for a window.

**After the founder's first look:** he saw no character in Canopy. She was not drawn on phones, on computers Canopy judged slow, on the first
screen or over the Till. Now: phones too (dashboard, Canopy, the phone app's first page), the first and locked screens, and the Aria button in
the dock wears her face, so she is there even while the Till is in front. Where 3D cannot run, her picture stands in her place.
Checked by `scripts/phone-pass/aria-everywhere.mjs`.

**After his second look:** "practice view was perfect, need all that for real". The real screen only acted when something was urgent, and his shop
(4 staff, 74 products, 2 suppliers, no empty shifts, few sales) had nothing urgent. Now every card always opens: order any stocked item, put anyone on
any stretch of the next seven days, mark anything down (`/api/aria-live/pick`). Where no sales speed is known she asks instead of suggesting. Tapping
her on the dashboard, in Canopy or on a phone opens that same screen (`DayBox`), with Ask as a tab. A new shift goes on the roster through the same
two steps as the roster page; if the week is not published the card says so. Not carried over from practice: a supplier "saying yes", because nothing
in Aria records a supplier's answer.

**After his third look:** "it just gives a feeling of a cute character there, not much of use, we need both". She now notices, goes there and fixes.
- `finds.ts` looks over the real rows (no model call): never clocked off, hours to approve, online orders waiting or never closed, late now, time off
  asked for, expired papers, a roster built and waiting, running out, sells without a cost, bookings to answer or to close, unsent and overdue
  invoices, supplier bills due, a till left open, unanswered messages and reviews. Each carries the address that already does that job.
- On a page she finds the row by its words, rings it, stands on it and holds the fix beside it (`Assistant.tsx`, `FindTag.tsx`, `spotOn`). In Canopy
  she does it inside the front window, and that window reads again (`SAVED_ELSEWHERE` in `changed.ts`).
- Rules so she is not a pest: one thing at a time; never while the owner types; other pages only for weight 60 and up, as one line; "Not today" lasts
  the day; after three of those only what cannot wait (85 and up). Whoever gets a message because of a tap is named on the card first.
- New sale, order, booking, clock-on or clock-off: she reacts within about 25 seconds.
- Left out on purpose: 65 old "stopped selling" flags from July. A review reply is saved in Aria, not posted to Google.
- Checked by `scripts/phone-pass/aria-finds-flow.mjs` (dashboard, Canopy desk and window, phone). The review draft was not run there: no AI key.
