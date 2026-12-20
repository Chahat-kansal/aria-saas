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
