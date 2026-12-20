# RUN-MICRO-10 — the ten micro-interactions

Branch `micro-10` (worktree `wt/micro`), from `main` @ 2e042b2. Not pushed (coordinator merges).

## SUMMARY (one screen)

_Filled in at the end of the run — see the bottom of this file while in progress._

---

## PHASE 1 — the library + demo page

**SCOPE.** `src/components/motion/` — one small library, no new dependency (framer-motion and
motion are already in package.json but were NOT used: everything here is CSS + ~a few hundred lines of
JS, so nothing heavy ships to the phone).

| # | piece | how you use it | reduced motion |
|---|---|---|---|
| 01 | `ToggleSquash` | `role="switch"` button, 44×44 hit area, thumb stretches mid-travel and lands with overshoot | thumb jumps |
| 02 | `HoldToConfirm` | hold 0.9 s (pointer, or Enter/Space held) to fill; let go early = nothing; short press ARMS ("Tap again to confirm"), second press within 4 s confirms (screen readers / can't-hold); release outside the button cancels | no hold at all — two presses only |
| 03 | `magnetic` (callback ref) | follows a mouse within 40 px, max 10 px, via the separate `translate` property | off; also off on touch devices |
| 04 | `useTabPill(active, 'pill'\|'underline')` | one glider copies the active tab's own background (or bottom border) and slides; scroll + resize aware | jumps |
| 05 | `SkeletonHandoff` + `SkeletonLines` | skeleton and content share ONE grid cell, crossfade 280 ms, then skeleton removed — no layout jump | instant swap |
| 06 | `ProgressButton` | button → spinner (or bar with `progress`) → ✓ / ✕ → label; blocks double-run; `false`/throw = fail | same states, no morph |
| 07 | `originPop` (callback ref) | a menu scales out of the point that was tapped (or the focused element, for keyboard) | off |
| 08 | `SearchExpand` + `searchGrow(el)` | icon → input with focus, Esc closes when empty; `searchGrow` animates an already-open box out of its icon | instant |
| 09 | `velocityTilt` (callback ref) | pointer/drag velocity tilts the card (≤ 8°), damped spring settles it | off |
| 10 | `LiquidHeart` + `LiquidBurst` | heart fills with a moving liquid wave + sage burst; `LiquidBurst` drops into an existing 👍/★ button | full/empty, no burst |

Pure logic (state machine, geometry, spring, wave path) in `motion-core.ts`; the stylesheet is a
string injected once (`motion-css.ts`) so it works from any client component and in jsdom tests.
Demo page: **`/dashboard/dev/motion`** (all ten, local state only, touches no data) + its tab title
(`PAGE_TITLES['/dashboard/dev/motion']`, required by the page-titles rail).

**NOT-SCOPE.** No wiring into real surfaces (Phase 2). No POS terminal changes.

**VERIFY.** `motion-core.test.ts` (16: hold timing, early-release cancel, arm window expiry, cancel
never confirms, AT click path, reduced-motion path, geometry/spring/wave) + `motion-render.test.ts`
(17: jsdom render + interaction for every component and the enhancers' reduced-motion/touch no-op).
33/33 green.

**MUTATION.** HoldToConfirm `onClick` → call `onConfirm` directly, AND `release()` → always confirm:
**9 tests red** (6 core, 3 render). Restored → 33/33.

**GATES.** scoped `tsc` (motion lib + demo page, own tsconfig) = 0 · eslint = 0 · canon-rail-guard
pass · full vitest: 600/601 files, the one failure was the page-titles rail for the new demo page →
fixed (title + layout) → 110/110.
⚠ **Full-repo `tsc --noEmit` could not complete during Phase 1**: four attempts were OOM-killed
(137/134) by memory shared with other agents' vitest runs (8 GB box). The full run is done once
on the final tree before the last commit — see Phase 2.
