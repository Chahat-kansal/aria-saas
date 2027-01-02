# RUN — ARIA-PHONE-1 (1 Jan 2027)

Founder's ask: a phone OS for business, where every Aria feature is its own app, with a normal phone's apps too. He approved the prototype first.

## Built
- `/owner/<shop>/phone`: glance screen, home pages, today's takings and who is on, app badges, dock, decisions and jobs pulled down from the top, all apps with search, wallpaper and icon shape, hold an icon to add or remove it.
- A strip on every Aria page opened from the phone, to go back to it. It shows only after the phone screen was opened in that tab.
- The installed owner app now starts on the phone screen (`pwa.ts` `start_url`). The five tabs are unchanged, and their header has a Phone link.
- `android/`: the Android app. See its README.
- The phone font (Nunito, SIL OFL 1.1) ships in the repo. Google Fonts twice returned an address Next could not read during builds here; once it hit `src/app/layout.tsx`, so live deploys carry that small risk today.
- No schema change, no new API route, no new AI call. Till code untouched.

## Decisions taken
- Manager and staff logins see only the apps their menu already allows, and no takings.
- Home-screen layout is kept on the phone, not in the database, because a table needs founder approval. It does not follow the owner to a new phone.
- Missing data shows as missing. There are no sample figures.

## Not done
- Not run on a physical phone, and not with a real signed-in account: the page was driven in Chromium with stand-in answers; the Android app was compiled and linted only.
- `check:live` not run (needs the live keys).
- iPhone: installed web app only. Apple guideline 2.5.8 rejects replacement home screens.
- Play Store listing, release signing key, Google sign-in inside the app, instant push (Firebase).

## Gates
- `tsc` 0 errors (full project). `vitest`: full run green on the push hook.
- `next build` exit 0, 466 pages. This 8 GB machine runs out of memory in the build's own type check and lint, so the passing run had those two off (both had already passed on their own). Vercel's build of this branch runs everything.
- Android: compiled, lint 0 errors.

## After his first try on his phone (1 Jan 2027)
"The scrolling isn't working properly and where's the ai character we built."
- Scrolling: every icon only allowed sideways dragging, so All apps (nearly all icons) could not be scrolled by a thumb on an icon. Fixed. A slow drag was also taken for a long press and opened the icon menu. Fixed. Pages now hold only the rows that fit, so none is cut off. My first tests used a mouse, which is why they passed.
- Aria's character (ARIA-LIVE-1) went live after this branch was cut. Merged. She is on the lock screen, stands on the dock, and is on her own icon. Tap her for the day; "Ask" there also opens an app by name, including ones installed on the phone. She shows only on the shop the owner is working in, because what she finds and fixes belongs to that shop.
- The older floating "A" button is off the phone screen, and the back strip no longer covers the owner app's tabs.
- Checked by `scripts/phone-pass/aria-phone-flow.mjs`: the real page, signed in, pretend database, real touch events, 390x800 and 360x640.

## The new look: iOS's discipline, Aria's own drawing (1 Jan 2027)
He rejected a cartoon look ("beautiful not childish"), then asked for iOS's rules as the inspiration, not a copy. He approved the picture and asked for a check against the design skills before the build.
- From Apple's guidelines: one four-column grid; glass only on controls that float, never on content; filled, simple icon shapes; 44-point taps; sheets that rise from the bottom and pull down to close; hold an icon for its quick actions; large titles and grouped lists; light and dark follow the phone.
- What the design check changed from the picture: colour now means the area (the same areas as the menu) and the phone's own apps are plain; the home screen has a card for what is waiting; wallpaper edges were darkened under white text; Aria's icon carries a ring that fills with the steps of the job she is doing.
- Her character is inside the Aria app (empty chat), not on the home or lock screen. The older floating "A" stays off the phone screen.
- Four wallpapers, each with a dark version (`scripts/aria-phone/wallpaper.py`); icons in `icons.tsx`. All drawn here. The neon wallpapers and icon shapes of the first version, which only ever existed on this branch, are gone.
- An iPhone uses its own font. Others get Inter (SIL OFL 1.1), kept in the repo.
- Android app: the wallpaper now runs behind the phone's own bars.
- Found while testing: at 3x Chrome left the corners behind a rounded sheet undrawn; a hold menu closed when the thumb lifted.
- Pages inside apps keep their present look.

## ARIA-PHONE-2: an OS, and the two designs he chose (1 Jan 2027)
He sent a video of ten Android launchers ("a combo of all these... features, animations, smoothness and functionality like a real OS"), then two pictures: the lilac one is the final design, the green one is the second, with a way to switch. "Just design": what the pictures show that Aria does not do was not built.
- Designs: Lilac (default), Green, and the look before them (Canopy) in the control panel, with light and dark of each. Each keeps its own arrangement. The flower and the ribbon are cut from his own pictures (`scripts/aria-phone/art-from-design.py`).
- Movement (`motion.ts`, `use-drag.ts`): the lock screen, search, decisions and the control panel follow the thumb on springs and can be sent back half way. Respects reduced motion.
- Open apps (`windows.ts`): an app grows out of its icon; on the bottom bar, flick up is home, hold half way shows everything open, slide left goes to the last app. Previews are copies of the page in this tab's memory only, with passwords blanked, and are dropped for another shop or person.
- Home screen as Grid, List or Tiles; drag to arrange, across pages; card sizes; undo; the apps usually opened at this time of day (counted on the phone only).
- Decisions: push aside for Later, or answer there. Anything with money, a PIN or a sign-in warning can only be opened, never approved from the list. "Later" is kept on this phone only; the Android alert does not know about it.
- New read-only route `/api/owner/phone-search` (products, customers, staff by name; owner only). `/api/weather?mode=now` and `/api/owner/tile?days=1` are additions; the old answers are unchanged. No schema change, no AI call, till untouched.
- Android app: torch, Wi-Fi, Bluetooth and mobile data states, volume, brightness (Aria's own screen only), back shuts panels first, dark status bar icons on light wallpapers. Android does not let an app switch Wi-Fi or Bluetooth itself, so those open Android's own panel.
- Left out of his pictures on purpose: music player, hotspot, screen record, focus and privacy buttons, and the laptop screen. Nothing on the phone is a dummy.
- Found while testing: moving the touched icon in the page makes the browser drop the touch, so icons are positioned and never re-ordered while being arranged.
- Gates: `next build` exit 0 with types and lint; vitest 10,083; touch test 81 of 81 at 390x800 and 360x640 (pretend database, Chromium). Not run on a physical phone, with a real login, or with `check:live`.

## ARIA-PHONE-3: speed (2 Jan 2027)
"It's so slow and animation isn't good." I had only tested on a fast machine. Measured with a production build, the processor slowed four times and a 90 ms network (`next start`, Chromium, pretend database):

| | before | now |
|---|---|---|
| go home from an app | 3.4 s | at once |
| open Stock | 1.1 s | 0.26 s |
| open Stock again | 1.3 s | at once |
| pulling panels down | 40 to 44 frames a second | 58 |
| closing panels | 42 to 43 | 59 to 60 |

- An app is now a live page in its own frame beside the home screen, as Canopy's windows are, instead of a page that replaces it. Three stay alive (two on a phone with 3 GB or less) and one is kept warm for the next app. `AppWindows.tsx`, `windows.ts`. The switcher shows the real pages; the copied pictures of ARIA-PHONE-2 are gone.
- A page that is moving or not in front has its animation frames held (`__apHold`). Aria's 3D character otherwise kept drawing behind everything.
- Movement after the thumb lets go is worked out once and handed to the browser as one transform and opacity animation (`Slider`, `curve`), so a busy page cannot make it stutter. Live blur and per-icon shadow filters are gone.
- The home screen asks the server for nothing while an app covers it, and reads again on the way home.
- Cost: one extra page load per visit for the warm page, and up to four small page fetches ahead of time.
- Not measured on a physical phone.

### From his screen recording on his own phone (2 Jan 2027, recorded on ARIA-PHONE-2)
- The buttons behind a decision showed through it in dark mode: the row is solid now.
- Lock from the control panel ran two full-screen movements over each other and his phone blanked half the screen: one waits for the other now. The same for Open apps and Arrange.
- An app's cover lifted when the page's frame existed, seconds before anything was in it: it waits for something to read. The cover is the home screen's own colour, not the app's, with a thin line if it takes longer than a second.
- The two round buttons of the dashboard run off a phone's edge: folded away inside the phone, as Canopy does.
- His real apps' icons were square beside Aria's rounded ones; two cards were both called Today; some decisions had stars in the text or no name.
- 7:52 am, a screenshot with the home screen pushed up by a keyboard's height: Search was pulled away while the keyboard was open, and the browser scrolled the phone itself to keep the box in view. The keyboard now goes first, the phone cannot be scrolled (`overflow: clip`), and anything that still moves it is put back.

## ARIA-PHONE-4: sales first, and a shorter waiting list (2 Jan 2027)
His approved design (artifact "Canopy", `Main.dc.html` and `Decisions.dc.html`), for Lilac and Green, light and dark, in Grid, List and Tiles. Canopy's home screen is as it was; its waiting list gets the new cards.
- Home: date and a small weather button, sales (Today and Week), two things that need an answer, Ask Aria as one bar, apps. The button opens the full weather: now, twelve hours, seven days. The old weather, greeting and small cards are all still under Add. A home screen saved earlier is upgraded once: the new cards go to the front and the rest stays as arranged.
- Figures: hourly takings from `getRevenueByDay`, the week from the same seven days as before, "Open since" from the saved opening hours. Missing is said: "No opening hours saved", "No weather", "No sales yet".
- Waiting for you: repeats are one card with a true count (`piles`). A countdown in the name is ignored, a different due date is not. Two bills must match to the word and the dollar, and every sign-in is its own card. Money, a PIN or a sign-in has Open and Later only. A connector item (sends something the moment it is approved) is never one tap either. Answering a repeat hides its older copies on this phone; they can be brought back.
- News is one list shared with the nudges (`src/lib/decisions/informational.ts`: brain_observation, aeo_profile_gaps), and never money, a PIN, a sign-in, an amount or compliance. Clearing it is stored on this phone only (`Saved.hidden`): no request is sent, nothing is answered or deleted.
- The filter button shows one area at a time, and leads to Rules and alerts and to the control panel it used to open.
- Dock icons grow under the thumb, and a slide can end on another app. Sizes are written straight to the icons (transform only). Reduced motion: no growth, no flying, no lift.
- Found while testing: when the news cleared under a thumb that was still down, the row that moved up was tapped and opened Stock. The list now changes only after the thumb is up.
- Additions to routes, old answers unchanged: `/api/weather?mode=full`; `/api/owner/tile?days=1` also gives `by_hour`, `hour`, `date`, `opens_hour`, `open`. No schema change, no AI call, till untouched.
- Checks: touch test 119 of 119 at 390x800 and 360x640 on a production build (pretend database, Chromium). Processor slowed four times: panels 56 to 61 frames a second, dock 61, clearing 60. Not run on a physical phone, with a real login, or with `check:live`.

### Made ready for main (2 Jan 2027)
He said "I like it". `main` was merged into `aria-phone` with no conflicts. Files changed on both sides, read by eye: proactive-tick, dashboard layout, owner-entry. One change after reading main: one-tap Yes now follows main's own rule for what may be answered without the app (`needsSignIn`, M188), so anything Aria carries out on a yes shows Open. Checks on the merged code: types 0, 10,434 tests, touch test 119 of 119, production build. Not pushed to main: that waits for his yes. Going live also means the installed owner app opens on the phone home screen and the owner pages get a Phone link.

## ARIA-PHONE-5: depth (2 Jan 2027)
He asked for "some 3d effect in there".
- Tilt (`depth.ts`, the phone's own motion sensor, no new app needed): wallpaper, icons, dock, cards and the lock screen clock move by different amounts; cards turn up to 5 degrees. However the phone is held becomes level within a few seconds, so text is sharp at rest. A card leans towards the thumb on it. Under a panel, in an app or while arranging, everything lies flat.
- Pages turn in space with the swipe (a CSS view timeline, no script). Browsers without it turn pages as before.
- Thickness and light, painted once: card and icon edges, a shadow under each picture, round sales bars, a light across the sales card, a rounder orb. Lilac and Green; Canopy gets tilt and page turn.
- Control panel, "3D depth" turns all of it off; the choice is kept on this phone. Reduced motion: no tilt, lean or turn.
- Found by measuring: page-turn layers slowed the tilt to 47 frames a second while no page was turning. They now exist only during a swipe: tilt 58. Page turn 51 to 56, panels 56 to 60, on a processor slowed four times.
- Also fixed: "Good afternoon, ..." cut off the name.
- Checks: touch test 127 of 127 on a production build. The sensor was imitated: not felt on a physical phone. An iPhone only gives the sensor after a tap, so there tilt starts once "3D depth" is switched off and on.

## ARIA-PHONE-6 — four features in 3D (2 Jan 2027)

Chahat: "I said 3d features not just animations". Asked which; he chose all four, and to keep the tilt and page turn from ARIA-PHONE-5.

- **My shop** (`/owner/<slug>/space/shop`): the real floor plan in 3D. Who is sitting, for how long, and what is on each open bill. Uses the till's own floor scene (`floor-scene.ts` gained `look()` and `where()`, nothing removed). Read only: no way to take money.
- **Shelf**: every product that counts its stock, on a shelf the thumb spins. How many stand there follows the real count; low and out are red. Product pictures where there are some, plain shapes where there are none.
- **Sales 3D**: a week as blocks, day by hour. A tap shows what sold in that hour.
- **Aria on the dock**: the character chosen in Settings. She goes to the waiting card, says what it is, and comes back. A tap makes her talk, a second tap opens the item (opens only, never approves). Switch: control panel, "Aria".
- Every room has the same facts as a list, which is also what a phone without 3D gets.
- No database change. New read-only, owner-only route: `GET /api/owner/space`.

Found by the tests and fixed: the new icons had pushed Stock off the first page on shorter phones (they now come after it); drawing Aria slowed page turns to 8 fps at 4x slowdown without a graphics chip (she now holds still under a thumb, 49 fps).

Checks: touch test 151/151 at 390x800 and 360x640. Not done: a physical phone, a real login, `check:live`. Tilt measured 21 fps in the moments she is moving, on a machine without a graphics chip; not measured on a phone.

Gates: tsc 0, vitest 10,597 green, lint 0 errors, `BUILD_EXIT=0`. This machine allows 6 GB, so type check, lint and compile ran one after another (`BENCH_BUILD=1`), not in one process; Vercel's preview runs them together. An open bill is decided by the till's own `isOpen`, so a paid bill left on a table is not counted.

## ARIA-PHONE-7 — Time machine and Clock off (2 to 3 Jan 2027)

Chahat asked for something nobody would expect, then "do it and make sure you do it better than them". Looked at Square (Squaremates), Toast IQ, Lightspeed AI (all chat helpers) and Sinqro Live Data, the one found that replays a shift (system states for disputes and training).

- **Time machine** (`/owner/<slug>/space/replay`): any day with a sale in about the last year, played in about a minute in the owner's own 3D room. One figure is one sale: in at the door, at the counter when it was paid, out. Somebody sits only where the sale was kept with a table. Staff stand there while they were clocked in. Races a usual or the best same weekday. Stops at the first sale, busiest half hour, biggest sale, quietest spell, and what ran out. The next open day is a guess from at least three of the same weekday, or says there are too few. Also a list.
- **Clock off** (`/owner/<slug>/rest`): reads eight things (sales, till, tables, team, online orders, tomorrow's roster, stock, answers) and says "You're fine" only when every one was read and none needs the owner. Then dark and quiet, for 3 hours, until 7 am, or until 7 am the day after. Wakes only for what was chosen, once each, and if the shop cannot be read for about 15 minutes. Comes back with what sold and what woke them, and a way into the Time machine.
- While the owner is off, Aria's other phone alerts to them are held, except what `allowance.ts` weighs as "always": safety, fraud, food safety, bank details and sign-ins. If that setting cannot be read, alerts go out as usual.
- No database change: the rest is one `agent_settings` document (`owner_rest`). Waking runs in the existing five-minute `live-sales` job, and when the open page or the Android app asks. No new cron, no LLM call.
- Android: the background check asks about a rest first, and wakes at any hour for it. Needs the new app file.
- Also fixed: on a busy phone a hold could open an app instead of its menu; how long the thumb was really down now decides.

Not done: a physical phone, a real login, a real push. Whether alert keys are set on the live site could not be read from here; the page says so itself when they are not. The five-minute job does not run on a preview. Sip Café's past sales have no tables kept with them, so nobody sits on those days.

Gates: every file type-checked (in three parts, `scripts/tsc-in-parts.mjs`: one go needs more than this machine’s 6 GB), vitest green, lint 0 errors, touch test 177/177 at 390x800 and 360x640, `BUILD_EXIT=0` (type check, lint and compile one after another).

## ARIA-PHONE-GLOSS, 2 Jan 2027: lit glass
Chahat: "I don't feel the phone os looks polished or looks same as the reference photos… more glossy and polished and beautiful."
- Lilac and Green, light and dark. `gloss.css` (loaded after `phone.css`) and the gloss layers in `icons.tsx`. Canopy look untouched. No feature, text, order or data changed.
- Icons: light dome, bright rim, light at the foot and the tile's own colour under it. The hard lower band and the dark slab edge are gone from these two designs.
- Cards, ask bar, dock, weather button and lock-screen notices are bright glass. The takings card is the brightest pane, figures in ink, instead of a solid block of colour.
- Home paper: `pearl-silk-*` and `aqua-silk-*`, made from the lock screen's flower and ribbon by `scripts/aria-phone/home-silk.py`. The old soft papers stay in the repo.
- Nothing blurs what is behind it, so nothing here costs a frame. Not measured on a real phone.
- Checked: tsc, 10,597 tests, production build, aria-phone-flow (151 checks) on that build.

## Going live (3 Jan 2027)

Chahat said yes. Joined with main (batch nine, SHOP-WALL, ROLE-WALL, BEAT-THEM, OWNER-ONLY). Clock off uses main's own "always" weight for what is never held.
- **Found while joining:** main's approve route now refuses a yes to something that changed since it was shown, but only for a page that says what it showed. The home screen's one-tap Yes did not. It now sends `shown`, and a 409 opens the full card, where the old and the new stand side by side.
- Checks on the joined version: every file type-checked (5,658), vitest 11,225 green, rail clean, touch test 177/177. The touch test was run again after ARIA-PHONE-GLOSS and BEAT-THEM-3 were joined: 177/177.
- `check:walls` lists 114 routes, all "as manager" (a working manager in their own shop), none as anyone else. `main` without the phone gives the same 114, so the phone adds none. No `owner/space` or `owner/rest` route is among them.
- Not checked: a physical phone, a real login, a real push, `check:live`.
- The phone up to ARIA-PHONE-6, with the lit-glass finish, went live first, from the Canopy session (`006e0b05`). This push adds ARIA-PHONE-7 and the one-tap fix.
- To go back: the production deployment of `006e0b05`.
