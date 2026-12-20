# RUN — FIX-ROUND-7 (autonomous)

Branch `fix-round-7` from `main` = `d2248d9`, worktree `/home/claude/wt/round7`. NOT pushed (sprint order).
`npm run build` skipped by sprint order. No DDL, no row writes. Read-only SQL: `aria_ai_calls` agent_key counts
(60 days) and the `pos_shift_audits` column list (project nxfzippunqvqsvkmwtjv).
Input: `/home/claude/reports/Phone audit fifth pass.md`. V1 was already fixed on main (`d2248d9`).

## SUMMARY (read this first)

**7 phases done, 0 parked.** Commits: P1 `9a930be` · P2 `cbec492` · P3 `9b22740` · P4 `0bb392e` · P5 `58b4aed` ·
P6 `8377241` · P7 (this log + palette + round test). Final tree: tsc 0 · vitest 530 files / 4,547 tests green · eval:ask 45/45
pass^5 · eslint 0 errors on changed files (warnings pre-existing) · canon-rail-guard pass. AI cost (RULE 11):
$1.2157 → **$1.2188 /business/day** (as-is).

The three things to know:
1. **The serif text was one bug, not sixteen pages.** Tailwind's `font-sans` (on `<body>`) pointed at
   `var(--font-sora)`, which is defined nowhere. A var() that does not resolve makes the whole font-family
   invalid, so every page that did not set its own font fell to the browser's default serif. Fixed at the
   source, plus 130+ stacks that hid their only generic family inside a var() fallback. A rail test now fails
   any stack in `src` that could fall to the browser serif. (Found on the way: the laybys deposit cell had its
   colour inside the font string.)
2. **Opening hours now live in one place.** Website chat's assistant (all three readers) reads Settings →
   Trading hours. The widget's old free-text hours are kept in the database and in its save payload, and are
   used only for a business that has never set trading hours — nothing anyone typed is lost. The page shows
   the hours read-only with "Edit trading hours in Settings →".
3. **"Aria says" no longer guesses a status.** Loyalty's card gets the same "is loyalty set up" flag Share's
   checklist reads; with nobody enrolled it states that plainly without a model call. A route the model writes
   in brackets ("(/pos/products)") becomes the card's link instead of printed text. Audit checks now has the card.

Not verified in a browser or on a phone (no cloud browser by order; no `.env.local`). Founder/auditor checks:
any of Staff / Integrations / Missed demand on a phone (should be sans-serif); Settings → Trading hours at 500px
(one line per day); Website chat → Opening hours panel; Website chat colour field and Customer hub links help
text (buttons should tuck); Loyalty card text; Cash flow card link; Audit checks card; AI usage "By feature".

---

## Audit row → phase map

| row | what | phase | status |
|---|---|---|---|
| V1 | Shopfront false success | — | already fixed on main `d2248d9` |
| V2 | Loyalty "program is live" / "0% of enrolled" | P1 | fixed |
| V3 | serif fallback on many pages | P2 | fixed (root cause + rail) |
| V4 | ISO dates on Finance / BAS | P3 | fixed |
| V5 | hours editor wraps on a phone | P4 | fixed |
| V6 | Website chat's own hours | P4 | fixed (editor is the source; old data kept) |
| V7 | Bio placeholder fragment | P5 | fixed |
| V8 | raw AI-usage feature keys | P5 | fixed (display only; data untouched) |
| V9 | US spelling in reel ideas | P5 | fixed (prompt fact + owner-copy sweep) |
| V10 | "(/pos/products)" as text | P1 | fixed |
| V11 | zero values in alarm colours; Missed demand band | P3 | fixed |
| U5 | /dashboard/staff "$0 / $0" | P3 | fixed |
| 31 | FAB over hex field / help text; Ask tab title; Share vs Sharing | P6 | fixed (geometry-tested, not on a phone) |
| 44 | Studio hero | P6 | fixed |
| 50 | Audit checks serif; no Aria card | P2 + P1 | fixed |
| 59 | FAB on Website chat colour field | P6 | fixed (same as 31) |
| N20 | purple/amber off-palette surfaces | P7 | fixed on every named surface |
| 35, 52 | kiosk UUID path; inventory opens on Valuation | — | not in this sprint's list |

---

## P1 — Aria says facts (V2, V10, row 50)  `9a930be`

- `lib/aria/insight-window.ts`: `loyaltyFacts()` puts the setup status (`pos_loyalty_config.public_enrol_enabled`,
  the flag Share's hub checklist reads) and the enrolled count into the prompt; nobody enrolled → deterministic
  sentence, no model call; a failed config read is "unknown", never guessed. `shareOfEnrolled()` → "—" at 0.
- page-insight loyalty branch: reads config + customers in parallel; customer read error now throws (RULE 7).
- `lib/aria/insight-text.ts`: `liftInsightPath()` / `withInsightLink()` — a parenthesised in-app route that exists
  (PAGE_TITLES keys + named POS routes; test checks each has a page) is removed from the sentence and becomes the
  link when the route's own link is the page itself. Applied once for every branch via `_POSTLinked` (the page
  name is passed by a WeakMap, not a second body read — WALL 11 forbids raw body reads).
- Audit checks: new `audit-checks` branch (pos_shift_audits, last 30 days; none → plain statement, no call) and
  the standard `<AriaSays page="audit-checks" />`.
- Mutations: drop the setup line from `loyaltyFacts` → 3 red; `liftInsightPath` keeps the path text → 1 red.
- Sweep: other `% of enrolled` renders: 1 (fixed). Other parenthesised-path text sources: none in page-insight.
- RULE 11: entries `fix_round_7_prompt_facts` (+$0.0004 mid) and `fix_round_7_audit_checks_insight`
  (+$0.0027 mid; $0 today — no audits recorded).

## P2 — fonts (V3, row 50)  `cbec492`

- `tailwind.config.js` sans: `var(--font-sora, var(--font-body, Outfit)), system-ui, sans-serif` (kept the sora
  reference; it now has a fallback). `globals.css` body/.font-ui/.font-display: generic outside the var().
- Mechanical sweep (17 + 26 + 35 files): bare `var(--font-ui|body|display|mono)` got a design-face fallback and a
  generic; `var(--x, A, B, generic)` became `var(--x, A), B, generic`. Design faces unchanged.
- Bug found: `pos/laybys` deposit cell had `fontFamily: "'JetBrains Mono',monospace', color: '#34D399"` — the
  colour was inside the font string. Fixed.
- Rail `lib/ui/font-stack.test.ts` scans every CSS/inline/constant stack in `src` + the tailwind theme.
  Exempt: reels edit-spec font NAMES (video renderer data, not CSS). Sweep result: 0 offenders.
- Mutation: put `var(--font-sora)` back → 1 red.
- **Misfiled into this commit** (a font-only file filter matched `fontSize` lines): the Share page h1
  ("Share with customers", P6), Custom features "Mine" tab/upvote sage (P7, Prompt55Extensions), and
  "Behaviour-based rewards" (P5, LoyaltyExtensions). All gated by the same final-tree gates.

## P3 — numbers and dates (V4, V11, U5)  `9b22740`

- Finance: forecast week + reconciliation dates `formatAuDate`. BAS: all period/due dates via `auDate()`
  (non-ISO shown as stored, never blanked).
- `lib/ui/zero-tone.ts` → Invoices tiles, Churn tiles, Winback "Revenue Attributed", BAS Net GST (red only
  when payable, sage for a refund, neutral at 0).
- Missed demand: root `var(--bg-base)` (the FIX-ROUND-4B `:has()` rule now paints main the same), header
  transparent.
- Staff: labour/revenue/hours "—" until there is a closed shift / a sale (and on a failed read).
- Mutation: BAS period back to raw → 1 red; zeroTone always coloured → 1 red.
- Sweep: other "zero in red" tiles in these four pages: Invoices "Outstanding"/"Paid" and Churn's other three
  tiles go through the same call (all neutral at 0). Not swept: other pages (out of the audit list).

## P4 — trading hours (V5, V6)  `0bb392e`

- Editor row: 5-column grid (day · Closed · opens · "to" · closes), selects `minWidth: 0`, so a day never
  wraps. Budget at 500px ≈ 352 of ~410px.
- `lib/trading-hours.ts`: `hoursRowsToDayText`, `legacyWidgetHours`, `widgetOpeningHours` (rows win; old widget
  text only when no rows). `lib/trading-hours-widget.ts`: server loader; a failed read (returned or thrown) logs
  and uses the widget's stored text — never an empty "no hours".
- Readers switched (sweep = 3): public widget chat prompt, embedded widget chat intent context,
  `buildWebsiteAssistantContext` (fed the resolved hours).
- Website chat page: hours read-only from `/api/settings/trading-hours`, link to the editor; checklist "Opening
  hours added" = trading hours or old text present. The save payload still carries `opening_hours` unchanged,
  so nothing stored is overwritten or lost (RULE 0).
- Mutation: legacy preferred over rows → 1 red; editor row back to wrapping flex → 1 red.
- First full vitest run caught the widget-chat test (mocked `@/lib/supabase`, the loader's admin client threw):
  the loader now catches throws too. 3 tests back to green.

## P5 — copy (V7, V8, V9)  `58b4aed`

- Bio placeholders: complete "e.g. …" sentences for retail, café, restaurant.
- AI usage: owner labels for every agent_key seen live (43 keys, read 20 Dec); `aria_intent_classifier` and
  `intent_classifier` share one label, so both views (which bucket by label) show one row. `KNOWN_AGENT_KEYS`
  rail. Mutation: remove one classifier label → 2 red.
- `lib/aria/au-english.ts` line added to reel ideas, social calendar, slow-day promo and media-describe prompts.
  Mutation: drop it from reel ideas → 1 red. Owner-copy sweep for favorite/color/organize/behavior/center/analyze
  in visible text: 3 hits fixed (Behaviour-based rewards, help centre, Analyse example). 0 "favorite/organize"
  in visible owner copy.
- **Parked (RULE 20 — customer message wording):** no AU-English line added to prompts that draft messages sent
  to customers: `aria/marketing-campaigns` (SMS), `aria/winback*`, `customers/[id]/winback`, `invoices/reminder`,
  `aria/auto-review`, `marketing/aria-generate`. A one-line addition each, for a human to approve.

## P6 — shell (rows 31, 44, 59)

- Why FabDodge missed: it probed only inside the button (corners inset 6px). The overlaps were slivers on the
  left edge (hex field right edge 445 vs button ~443; help text ending ~438 next to a button whose ring extends
  past its box). `probePoints()` now probes the button + 8px clearance with extra left/top-edge points, and text
  rects are tested against that zone. Geometry tests use the audit rects; the old probe is shown to miss them.
  Mutation: clearance 0 → 2 red.
- Ask Aria tab title: `app/dashboard/ask-aria/layout.tsx` (title only) + PAGE_TITLES entry.
- Sidebar: "Share with customers" (customer hub + kiosk) vs "Accountant & partner links" (settings/sharing);
  page titles match. Mutation: label back to "Sharing" → 1 red.
- Studio hero: "Make images for your shop — posts, posters and promo banners".

## P7 — palette (N20) + round test + this log

- Social: the page's `violet` key now holds sage, `forest` added; filled buttons → forest with white text; all
  purple tints → sage; Reels banner and "Feed posts" pill amber → sage; "Aria can make" chips one status colour.
  Instagram's pink connect button (platform brand) kept.
- Inventory insight bar, Variance Chart/Table tabs, In-store "ideas" tile, Reels "Upload your own" card → sage.
  (Custom features "Mine" tab landed in P2's commit, see above.)
- `lib/ui/phone-audit-5.test.ts`: 35 assertions across all phases.

## Gates (final tree)

tsc 0 (`NODE_OPTIONS=--max-old-space-size=6144`; first attempt OOM-killed while another session's tsc ran,
retried) · vitest 530 files / 4,547 tests green · eval:ask 45/45 pass^5 · eslint changed files 0 errors ·
canon-rail-guard `--base=d2248d9` pass · `npm run build` not run (order) · no push.
Intermediate commits were not each type-checked on their own: the gates ran on the full final tree and the
phases touch disjoint files.

## NOT done, and why

- No browser/phone render check (order: no cloud browser; no `.env.local`). FabDodge tuck, the hours row width
  and the fonts are proven by unit/geometry/rail tests only.
- Customer-message prompts (P5 parked list).
- Rows 35 and 52 were not in this sprint's list.
- `/api/pos/sales` revenue on the Staff tile is summed client-side without a status filter (pre-existing); the
  tile now shows "—" with no sales but the sum itself was not changed — a later revenue-rail sweep item.

## Discovered

- `--font-sora` never existed; any future `var(--x)` without a fallback in a font stack is caught by the rail.
- `var(--font-ui)` is defined only under `/pos` (pos-design-system.css); dashboard pages that used it bare were
  invalid. The fallback now covers them; a dashboard-level `--font-ui` token would be cleaner (later).
