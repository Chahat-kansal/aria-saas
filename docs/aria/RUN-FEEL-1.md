# RUN-FEEL-1 — "Premium feel" moves 16 and 17 (Aria beyond the frontier)

**Summary (written for someone who has been away all day)**

- Phase 16 (motion tokens): DONE — one tokens module, built on the canonical file `src/lib/motion.ts`.
- Phase 17 (baked light layers): see the phase section below.
- Local commits only. Nothing pushed (instruction for this run). **Not verified in a browser** — every
  visual claim here is from code and numerical checks, not from looking at a rendered page.

Three things to know:
1. The repo has two motion packages installed (`framer-motion` 11 and `motion` 12), but **all 11 call
   sites import `framer-motion`; `motion` is imported nowhere**. The tokens build on framer-motion. No
   third library was added. Removing the unused `motion` package is a separate decision (not done).
2. A low-power tier now exists (`resolveMotionTier` / `useMotionTier`): `reduced` for
   prefers-reduced-motion, `low` for ≤4 GB RAM, ≤4 cores or Data Saver. It is wired into `FadeUp`
   only in this run. Everywhere else it is available but not yet consumed.
3. Before declaring the look "as good or better", someone has to open the POS login, POS shell, the
   register screen and the Reels history tab on a real tablet and eyeball them.

---

## PHASE 16 — one motion tokens module

**Preflight.**
- Motion imports: 11 files, all `from 'framer-motion'`. There are 0 imports of `motion` or `motion/react`.
- Existing token homes: `src/lib/motion.ts` (springs, stagger and `useReducedMotion`, consumed by
  `POSSidebar`). Also `src/lib/anim/spells.ts`, a CSS keyframe library with its own durations. It is
  zero-dependency by design, so it was left alone. `src/components/aria-motion/` holds only
  `VerifyCore.tsx`.
- Decision: extend `src/lib/motion.ts` in place. Existing exports are unchanged.

**Files changed**
- `src/lib/motion.ts` (+137): added `duration` / `durationMs` (150 / 210 / 400), `ease` / `cssEase`
  (standard, enter, exit), `moreSprings` (lift, tab, sheet; these are numbers already used in the app),
  `MotionTier`, `resolveMotionTier`, `readMotionTierSignals`, `useMotionTier`, `tierTransition`,
  `tierOffset`, `glassAllowed` and `LOW_END`.
- `src/lib/motion.test.ts` (new, 12 tests).
- Value-identical migrations:
  - `FadeUp`: spring 200/25 → `springs.smooth`. It also now uses the tier: under reduced motion there is
    no travel and the change is instant; on the low tier it uses a tween. This adds behaviour; nothing
    is removed for full-tier users.
  - `HeroCards`: 300/20 ×3 → `moreSprings.lift`.
  - `BottomNav`: 420/34 ×2 → `moreSprings.tab`, and the CSS `cubic-bezier(0.22, 1, 0.36, 1)` ×2 →
    `cssEase.standard`.
  - `DailyBriefingModal`: 300/28 ×2 → `moreSprings.sheet` (keeps `delay: 1`).
  - `LayoutWrapper`: `[0.16,1,0.3,1]` → `ease.enter`.
  - `LayoutSwitcher` and `SandwichBuilder`: `0.15` → `duration.fast`.

**Sibling sweep.** 11 framer-motion files were checked. 7 were migrated. 4 were left because they hold
non-token values, and swapping them would change behaviour:
- `CursorAura`: spring 200/30.
- `ModifierModal`: 280/28. It is a POS sheet.
- `LayeredProduct`: 260/22, mass 0.9.
- `POSSidebar`: `duration: 0.12` ×3 (it already uses `springs.*`).

**Mutation check.** `resolveMotionTier` was changed so that reduced motion no longer wins over the
device signals. 1 test went red ("prefers-reduced-motion wins over everything"). After the revert, all
12 were green.

**Gates**
- `tsc`: the full-project run was OOM-killed (exit 137) because another worker shares the memory limit.
  A scoped `tsc -p` over every touched file plus its transitive imports passed with exit 0.
- `vitest`: `src/lib/motion.test.ts` passed 12 of 12. No other test references these files.
- `eslint`: 0 on the touched files.
- `canon-rail-guard --working-tree`: pass.
- `npm run build`: not run (memory limit, shared tree). The pre-push hook did not run, because nothing
  was pushed.

**Not done, and why**
- No consolidation onto the `motion` package. That needs its own decision.
- `spells.ts` durations were not re-pointed to the tokens. It is a deliberate zero-dependency CSS
  library, and its `.4s`/`.45s` values are not token values.
- The tier is not yet wired beyond `FadeUp`.

---
