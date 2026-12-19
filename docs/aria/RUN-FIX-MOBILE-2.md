# RUN-FIX-MOBILE-2 — phone layout, links and loaders (autonomous)

Branch `fix-mobile-2` off `main` @ `00d978a`, worktree `/home/claude/wt/fix-mobile`. Input: `Phone audit of every page.md`
(20 Dec 2026, 500×900, production). Slice: **LAYOUT, LINKS, LOADERS**. A sibling agent owns wrong statements / false states on
the same pages (BAS, cash flow, finance, dashboard cards, AriaSays wording, "all clear" empty states) — this run kept to
layout/CSS, links and loaders and lists every overlap below.

Not pushed (instruction). `npm run build` skipped (instruction). No DDL. Gates per phase: `tsc --noEmit` (6 GB heap — 4 GB
OOM-aborts on this tree), eslint on changed files, full `vitest run`, canon rail guard.

<!-- SUMMARY is written at the end of the run, below this line. -->

## Phase log

### PHASE 1 — phone layout rail + the two floating buttons
- **Files:** `src/app/globals.css` (+≈55, one `@media (max-width: 640px)` block — desktop untouched), `src/components/AriaFloatingButton.tsx` (+2, class `aria-fab-talk`), `src/components/aria/AriaBrainPanel.tsx` (+4, classes `aria-fab-brain` / `aria-brain-drawer`, `aria-label`), `src/lib/ui/mobile-rail.test.ts` (new).
- **What changed on a phone:** "A" (Talk to Aria) shrinks to 44 px at bottom-right 12 px; 🧠 shrinks to 40 px and stacks above it at 64 px (was 180 px up, over page buttons); the brain drawer goes full-width inside 12 px gutters; the dashboard's scrolling `<main>` gets 120 px bottom room so the last card/button can always be scrolled clear of both buttons. Opt-in helpers for later phases: `m-stat-row` (2-col stat cards), `m-tab-scroll` (tab bar scrolls inside itself), `m-stack` (side-by-side panes stack), `m-table-scroll` (+ `min-width:640px` table), `m-wrap`, `m-full`, `m-auto-height`, `m-pad`, `m-order-first`, `m-canvas`.
- **Decision:** a first draft also put `overflow-x:hidden` on the dashboard `<main>`; removed before commit — hiding sideways overflow makes cut-off content unreachable (RULE 0). Each page is fixed instead.
- **Sweep:** `position: 'fixed'` + bottom/right floating launchers in components → 2 (these two). Others found (`ApiErrorToaster`, `InstallPrompt`, `SpotlightTour`) are transient toasts/overlays, not permanent — untouched.
- **Mutation:** removed `className="aria-fab-talk"` → 1 of 12 rail tests red.
