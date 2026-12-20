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

## PHASE 2 — wired into Settings, the owner app, the dashboard and Studio

**SCOPE.**
| # | where | what changed |
|---|---|---|
| 01 | Settings → Capabilities (6 switches); owner app Channels (channel, brief, nudges, recap switches) | was a checkbox-styled switch / a hand-rolled switch → `ToggleSquash` (same role, name, checked, disabled, same handler) |
| 02 | Settings → Delete my account | `HoldToConfirm` **added on top of** the typed "DELETE MY DATA" gate (button still disabled until typed; `deleteAccount()` still re-checks). Label "Hold to delete account" |
| 04 | Settings tab bar (underline glides); owner Decisions domain chips (filled pill glides, scroll-aware); owner bottom nav (pill glides) | `useTabPill`; added `aria-pressed` / `aria-current="page"` so the active tab is announced (it was visual only) |
| 05 | Dashboard → Morning command centre live tiles | `SkeletonHandoff` around the existing skeleton/tiles ternary — same three states |
| 06 | Settings → Download my data; Capabilities → Make my export | `ProgressButton`; the two handlers now also return whether they worked (additive) |
| 10 | Studio favourite (★ on each asset and on the last generation) | `LiquidBurst` inside the existing button + `aria-pressed`, an accessible name on the ★-only button |

**Found in the sweep (RULE 16 #4):** `src/lib/motion.ts` (FEEL-1) is the canonical motion-token
file with a motion **tier** (`full` / `low` / `reduced`). The Phase-1 library had its own
reduced-motion read. Now: `prefersReducedMotion()` reads the canonical tier; magnetic + velocity tilt
run only on the `full` tier (also off on low-end tablets / data saver); origin-pop and search-grow use
`durationMs` / `cssEase` tokens. Also found and NOT replaced: community `BottomNav` already has a
framer-motion `layoutId` tab pill and `components/ui/TapWiggle` — both untouched; `useTabPill` exists
because it attaches to existing markup without restructuring it.

**NOT-SCOPE.** Goals have no favourite (no column) and recipes in Ask are not saveable — see
"NOT done". POS terminal untouched.

**VERIFY.** `motion-wiring.test.ts` (12: each wiring above, delete-account hold is in addition to the
typed gate, POS terminal imports no motion). Motion + lib/motion + the 10 suites that read these
files: 260/260.
**MUTATION.** ChannelsPanel `Toggle` swapped back to a plain button → "01 toggles" red (1/12).
**GATES.** scoped `tsc` over the 7 edited files + everything they import = 0 · eslint 0 errors.

## PHASE 3 — wired into Ask (and its sheets, cards and searches)

**SCOPE.**
| # | where | what |
|---|---|---|
| 02 | `ActionApprovalCard` — Approve on a proposal that **has a money line** (`actionMoneyLines(planned).length > 0`) — also reached by `StagedActionCard`, which reuses it | `HoldToConfirm` in front of the SAME `onApprove` → same server gate. Hint under it: "Hold Approve, or tap it twice — money moves only after this." Non-money proposals keep the one-tap Approve; propose-only keeps "Save as plan" |
| 03 | Ask send (welcome `.send` and composer `.send2`) | `ref={magnetic}` — mouse + full-tier only |
| 04 | Ask rooms pill nav; Quick / Think it through switch | `useTabPill(room)`, `useTabPill(depth)` |
| 05 | An Ask answer before its first words | `SkeletonHandoff` (3 shimmering lines) around `AnswerMarkdown`; stage label + cursor unchanged |
| 06 | Document card "Refresh figures" | `ProgressButton`; `post()` now also returns whether it worked |
| 07 | Ask export ⤓ menu; ComposerAssist @/ list; Share sheet; Recipes sheet | `ref={originPop}` |
| 08 | Your threads search; dashboard search (command bar) | `searchGrow()` when they open (both already open focused on a search box, so the box grows out of its icon rather than adding a tap) |
| 09 | Document (artifact) card; recipe rows; skill cards and job cards | `ref={velocityTilt}` |
| 10 | 👍 on an answer | `LiquidBurst` inside the existing button (text, label, handler unchanged) |

**Fix found on the way:** the Ask `.nav` is `position:absolute`; the Phase-1 CSS gave every pill
host `position:relative`, which would have pulled the rooms nav out of place. The hook now sets
`relative` only when the host is `static`.

**VERIFY.** Wiring rail +16 rows (28) incl. "money approval: hold is in front of the same onApprove;
non-money and propose-only paths unchanged". jsdom render of the real `ActionApprovalCard`: a money
proposal is NOT approved by one tap and IS by the second; a no-money proposal approves on one tap
as before. All 39 suites that read these files: 589/589.
**MUTATION.** Money Approve swapped back to the plain one-tap button → "02 hold — money approval"
red (1/28) (and the render test's one-tap assertion would fail too).
**GATES.** scoped `tsc` over the 11 edited files + everything they import = 0 · eslint 0.
