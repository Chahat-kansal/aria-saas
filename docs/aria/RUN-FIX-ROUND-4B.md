# RUN-FIX-ROUND-4B — phone audit third pass: UI + business-type wording slice

Branch `fix-round-4b` from `main` @ `6e40788`. Input: `reports/Phone audit third pass.md`
(screenshots `shots/audit3/`). Autonomous (RULE 20). Not pushed (coordinator merges). No DDL.
Another agent owns truth / Ask Aria / data rows (T1, T2, T3, T5, T6, rows 45, 61 …) — not touched here.

## SUMMARY (written last — see bottom of file for the audit-row map)

_(filled in at the end of the run)_

---

## PHASE 1 — floating buttons can never cover content on a phone (rows 24, 31, 59, N17)

**Cause.** Earlier rounds fixed each page by hand. FIX-ROUND-3B lifted the 🧠/A buttons above
Website chat's "Preview widget" (`m-bottom-bar`) — which is exactly what put them on the Primary
colour field. Hand fixes move the overlap; they cannot remove it.

**General fix.**
- `src/lib/ui/fab-dodge.ts` (pure, tested) + `src/components/ui/FabDodge.tsx` (DOM wiring), mounted by
  BOTH floating buttons (`AriaFloatingButton`, `AriaBrainPanel`), installed once.
- Phone only (≤640px). At rest, it samples the buttons' home position (centre + 4 corners) with
  `elementsFromPoint`; if a control (input/button/link/label/tab…) or a text node sits underneath,
  the buttons **tuck** to an 18px tab at the right edge (still tappable — the tab is the button).
  While the page scrolls they tuck; while a field has focus (keyboard up) they hide. Re-checks on
  scroll-idle, focus, resize and DOM changes (throttled ≤4/s). Desktop: attribute never set.
- `globals.css` phone block: `body[data-fab-state=tucked|hidden]` rules. Existing `m-fab-clear`,
  `m-bottom-bar` and the 120px main padding are kept (RULE 0).
- Ask Aria rooms pill (N17): `.ax-surface .nav` keeps one line on a phone, sits left of "New chat",
  and ends at ~60px, inside the stage's 88px top padding — it can no longer reach the conversation
  header. Scoped to `.ax-surface` so no other `.nav` changes.

**Rail.** `fab-dodge.test.ts` — any owner page that pins its own control bottom-right must mark it
`m-bottom-bar` (centred toasts exempt; slow-day's transient copied-toast exempt by name).

**Mutation checks (5, all went red):** drop `covering` from `decideFabState` → 1 red · remove
`<FabDodge />` from AriaBrainPanel → 1 red · rename the tucked CSS selector → 1 red · drop
`white-space:nowrap` from the pill → 1 red · drop `m-bottom-bar` from website-chat → rail red.

**Sweep.** `fixed bottom-* right-*` / inline `position:'fixed'…bottom…right` on `app/dashboard/**`:
11 fixed-bottom hits; 1 bottom-right control (website-chat, already marked), 1 transient toast
(slow-day), rest centred toasts or the classic Ask avatar (pointer-events none). 0 offenders.

**NOT done.** Rendered check in a browser: this environment has no Playwright browser and no
`.env.local`, so the tuck was proven by unit + geometry tests (the Website chat hex-field rect from
`website-chat-fab.jpg` is a test case), **not exercised on a phone**. Founder/auditor to check:
Website chat (scroll to Appearance), Settings › Scheduled reports (empty state), Settings › Customer
hub links (weekly target help), Ask Aria conversation header at 500px.

## PHASE 2 — business-type wording (rows 34, 35, 51, 53, N19, T10 placeholder)

**Helper.** `src/lib/industry/vertical-copy.ts` — `copyVertical()` on top of the canonical
`resolveProductIndustry` (missing industry → retail, as the dashboard does; bakery → café; every
retail subtype → retail) and ONE table of strings per vertical. Hook `useVerticalCopy()` added to
the existing `lib/industry/use-industry.ts` (no fourth resolver). Café/restaurant keep the exact
wording they had — nothing a café saw is lost.

**Routed (15 files, 21 strings):** Custom features (punch-card chip, "10th coffee" placeholder) ·
In-store kiosk (metric tile, toggle label, QR poster line — the toggle still writes
`recipe_suggestions`, metric still reads `recipes_suggested`) · Online ordering ("menu" → "shop") ·
Invoices (tab "Services" → "Items" for retail, button, modal title, empty state — data/API
unchanged) · Social (post placeholder "happy hour", hashtag + CSV placeholders) · Loyalty ×2
(reward placeholder) · LoyaltyExtensions (perks, category) · Website chat (product list) · Reels,
Studio (prompts) · Community profile (bio) · Delivery (store name) · Staff training (role tags).

**Mutation checks (2, both red):** missing industry → café: 1 red (+ rail) · restore the "10th
coffee" literal in custom-features: rail red.

**Sweep.** `coffee|barista|flat white|latte|café|happy hour|recipe` on `app/dashboard` +
`components/dashboard`: 255 raw hits before (most are comments, café-only pages such as
/dashboard/recipes, industry branches, or prompts). 17 placeholder/label hits on shared owner
pages → 15 routed; left, with reason:
- `loyalty/page.tsx` and `pos/loyalty/page.tsx` DEFAULT `stamp_reward_text: 'Free coffee'` —
  stored data that reaches customers when saved: **message wording → PARKED**.
- `timed-prices` / `promotions` "Happy Hour" examples — valid for liquor retail too; left.
- `recipes/page.tsx` "Oat flat white" — the recipes page is a food-service page; left.
- `social/page.tsx:2018` reel prompt placeholders (influencer "walks into your café") and
  `staff/training` "coffee-dial-in" game-round example — listed for a later pass.

## PHASE 3 — Staff page (row 27)

- **Clock in/out** is now a `<select>` of the business's ACTIVE staff (`/api/staff/members?status=active`)
  via `lib/staff/clock-in-picker.ts`. **Semantics unchanged:** the widget still POSTs only
  `{ staff_name }`; each option's value is exactly `${first_name} ${last_name}`.trim(), the string
  `/api/pos/timesheets` matches (a test reads the route and asserts the matching line byte-for-byte),
  so staff_id / staff_member_id / staff_name / pay rate written are identical to a correctly typed name.
  Preferred name + position show in the label only. No staff → "Add a staff member to clock in →".
  If the staff list cannot load, the old free-text box is the fallback (RULE 0). Clock-in stays
  disabled until a listed person is chosen; the picker is locked while someone is clocked in.
- **Stray divider** after "Team": the tab/link separator scrolled into view on a phone; it now carries
  `m-hide-phone` (new phone-only helper in globals.css). Desktop unchanged.
- **Dates**: Schedule week header, Timesheets "Week of", Timesheets date column → `formatAuDate`.
  Sibling sweep on `app/dashboard/staff/**`: 3 more raw ISO dates in `staff/[id]` (expiry badge, leave
  start/end) → formatAuDate (raw value kept as fallback for non-date strings). 0 left.
- **Mutation checks (3, all red):** picker value = preferred name → 3 red · drop the select's label → 1
  red · revert week header to raw ISO → 1 red.
- **Discovered — PARKED (data path, not wording):** `monOfWeek()`, `weekDates`, `navWeek` and the
  timesheet week maths build dates with `new Date(...).toISOString().slice(0,10)` from LOCAL midnight.
  In Australia (UTC+10/11) that yields the PREVIOUS day, so on an Australian phone the Schedule week can
  run Sun→Sat and fetch/create shifts for the wrong dates. The auditor's browser ran on UTC, so it
  looked right. Fixing it changes which dates shifts are read/written for → needs its own sprint with a
  local-date helper (several already exist in lib/date-au.ts / business-time; pick the canonical one).
- **NOT done:** not exercised in a browser (no Playwright browser / session here).

## PHASE 4 — Profile clip + Profile / Revenue Council console errors (rows 29, 30)

- **Revenue Council — PROVEN cause, fixed.** `dashboard/agents` `loadSettings()` sends a GET to
  `/api/agents/council/settings` on every visit; that route exported only `PATCH`, so every visit got a
  **405** (a browser console error) and the saved mode was never shown. Added a read-only, owner-scoped
  `GET` (same business resolution as PATCH and the sibling `/api/agents/council`; columns verified live
  in `information_schema`: agent_type, mode, council_priority, config, updated_at all exist). Returns
  `{ settings: row | null }` — the shape the page already reads (`d.settings?.mode`). Additive; the only
  consumer is that page. Vercel runtime logs for the audit window (03:00–03:35 UTC) show `agents/council`
  and `agents/council/history` OK and no server error on any agents route — consistent with a 405 that
  never reaches the handler.
- **Sibling sweep (GET fetch → route without a GET handler), all `.tsx`:** script over every
  `fetch('/api/…')` without a method. After discarding template-literal false positives (checked by
  hand, RULE 16 #5): **2 real dead GETs outside this slice, listed not fixed** —
  `/pos/price-sets` calls `/api/pos/price-sets` (no such route — the page can never load or save) and
  `/print/purchase-order/[id]` calls `/api/business/profile` (no such route; caught, falls back).
- **Profile console errors — probable cause, NOT fixed (cannot prove without a browser):** the page's
  own reads all check their errors; the Passkeys panel calls `supabase.auth.passkey.list()` (GET
  `/auth/v1/passkeys`), which, with passkeys switched off in the Supabase project, returns an error
  response — the browser logs every failed request as a console error. The screen's "NOT AVAILABLE YET"
  state is only reachable via that failed request, so the error is expected until passkeys are switched
  on. Left as is (removing the probe would remove the panel's live detection).
- **Profile "Sign out everywhere…" clipped:** the sign-out group now takes its own full-width row on a
  phone (`w-full sm:w-auto`, button `whitespace-nowrap`). `phone-audit-3b.test.ts` row-30 assertion
  rewritten to the new class list (the old classes are all still present; test notes why).
- **Mutation checks (2, both red):** delete `export const GET` → 1 red · drop `w-full sm:w-auto` → 1 red.

## PHASE 5 — ⌘K search ranks the owner's Customers page first (T7)

`AriaCommandBar` had no `/dashboard/customers` entry at all, so "Customers" could only find
`/pos/customers`. Added it (the POS one is now labelled "POS customers", matching page-titles.ts) and
ranked results through new `lib/ui/palette-rank.ts`: exact label → starts-with → contains → other
matches; within a band, an owner in the dashboard gets `/dashboard` routes before `/pos` (a cashier in
`/pos` the reverse). Same filter, same cap of 5. The old bad-answer thread preview in T7 is stored
conversation data — not touched (another agent owns Ask).
**Mutation checks (2, red):** context rank always 0 → 2 red · break the /dashboard/customers entry → 1 red.

## PHASE 6 — /pos/import method cards stack on a phone (T9)

Option grid carries `m-stack`. Off-palette blue `#006AFF` (the page's `C.violet`) → forest `#2D5240` for
fills with white text; text/borders on dark → sage `#7FB897` (`C.sage`); Shopfront gradient and the
violet/cyan tints → greens. **Mutation checks (2, red).**

## PHASE 7 — Social empty state matches the button state (T10)

"Click 'Generate new'" is shown only when a channel is connected; otherwise it says to connect Instagram,
Facebook or Google Business to unlock "Generate new". Sibling sweep of `Click "…"` / `Tap "…"` empty
states on owner pages (11 hits): 1 more mismatch — Social's reel empty state named a "Create New Reel"
button that does not exist (it is "Open Reel Studio →"); fixed. Others name real, enabled buttons.
(The "happy hour" placeholder half of T10 was Phase 2.) **Mutation check: red.**
