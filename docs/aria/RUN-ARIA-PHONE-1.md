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
