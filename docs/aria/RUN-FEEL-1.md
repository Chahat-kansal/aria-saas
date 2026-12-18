# RUN-FEEL-1 — "Premium feel" moves 16 and 17 (Aria beyond the frontier)

**Summary (written for someone who has been away all day)**

- Phase 16 (motion tokens): DONE — one tokens module, built on the canonical file `src/lib/motion.ts`.
- Phase 17 (baked light layers): DONE for all **12 animated large-blur orbs**. Each live `filter: blur(40–120px)` is
  replaced by a static radial gradient that was computed from the same Gaussian, so it is the same light by
  construction. The 3 large *static* glass panels and the 3 static orbs are listed, not touched.
- Local commits only. Nothing pushed (instruction for this run). **Not verified in a browser** — every
  visual claim here is from code and numerical checks, not from looking at a rendered page.

Three things to know:
1. The repo has two motion packages installed (`framer-motion` 11 and `motion` 12), but **all 11 call
   sites import `framer-motion`; `motion` is imported nowhere**. The tokens build on framer-motion. No
   third library was added. Removing the unused `motion` package is a separate decision (not done).
2. A low-power tier now exists (`resolveMotionTier` / `useMotionTier`): `reduced` for
   prefers-reduced-motion, `low` for ≤4 GB RAM, ≤4 cores or Data Saver. It is wired into `FadeUp`
   only in this run. Everywhere else it is available but not yet consumed.
3. The baked gradients are mathematically checked: the computed glow matches a brute-force 2-D convolution
   and conserves total light within 3%. Before declaring the look "as good or better", someone has to open the POS login, POS shell, the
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

## PHASE 17 — pre-baked light layers instead of animated large blurs

**Method.** Each orb was a `radial-gradient(circle, rgba(c,a), transparent 70%)`, or a solid disc,
with `filter: blur(σ)` on an element that also runs an infinite scale/opacity keyframe. Here is what
replaces it:
- `src/lib/anim/baked-glow.ts` convolves the exact source profile with the Gaussian CSS uses. It uses
  the radial form with a scaled Bessel I0 from Abramowitz & Stegun.
- It then emits a 24-stop `radial-gradient(circle closest-side, …)` on a box enlarged by 3σ.
- A negative margin keeps the centre in the same place.

The animation is unchanged. It now moves a static texture (transform + opacity only), and no filter
runs at runtime.

**Pre-baked, not computed at runtime.** A cold bake measured about 10 ms per orb on this machine, which
is too much for module load on a cheap tablet. So the values are generated at dev time into
`baked-glows.generated.ts` by `npx tsx scripts/bake-glows.ts`, from `glow-sources.ts` (each site's
original numbers). A test fails if the committed constants ever drift from a fresh bake.

**Sites replaced (12, all animated):**
- `POSShell`: 3 orbs, blur 120 / 100 / 80.
- `POSUserLogin`: 3 orbs, blur 80 ×2 / 60.
- `/pos` register page: 4 orbs, blur 60 / 50 / 40 / 60.
- Terminal session-gate orb: blur 80. This is the register-closed screen, not the sale path; only its
  style changed.
- Reels history drifting blobs: 2, blur 100.

**Files**
- New: `src/lib/anim/baked-glow.ts` (+131), `baked-glow.test.ts` (+109), `glow-sources.ts` (+33),
  `baked-glows.generated.ts` (+17, generated), `scripts/bake-glows.ts` (+28).
- Edited: `POSShell.tsx` (±7), `POSUserLogin.tsx` (±7), `app/pos/page.tsx` (±9),
  `app/pos/(fullscreen)/terminal/page.tsx` (+1 import, 1 line), `app/dashboard/reels/page.tsx` (±7).

**Fidelity evidence (numerical, not visual).**
- Accuracy: the radial integral matches an independent brute-force 2-D Cartesian convolution within 2%
  of peak, checked at 5 radii for 3 real sites.
- Light conserved: total alpha before and after agrees within 3%.
- Gradient vs profile: the emitted 24-stop gradient tracks the blurred profile within 2% of peak
  everywhere.
- Caveat: browsers implement `blur()` as an approximation of a Gaussian (typically 3 box passes), so
  real pixels will differ slightly from both.
- Sizes: the largest box is the POSShell violet orb at 1216 px. It is painted once and contained by
  parents with `overflow: hidden`, as before. The `/pos` open-register orb is `position: fixed`.

**Sibling sweep.** Searched `blur-3xl`, `blur-[40-99px]` and `blur(40–199px)`: 18 hits. Breakdown:
- 12 replaced (above).
- **Left alone, not animated:**
  - `app/pos/login/page.tsx:106–107`: 2 static orbs, blur 80 and 60.
  - `app/[slug]/rewards/RewardsClient.tsx:326`: static ring glow, blur 40.
  - `aria-tokens.css` `--glass-blur-strong` token: `blur(40px)`, used by `POSSidebar:894` (protected-adjacent; not touched).
  - Terminal `page.tsx:2736` and `:3242`: `backdropFilter: blur(40px) saturate(1.4)` on the two large
    content panels (product grid and cart).
- Why the terminal panels were left: swapping them for a solid tint would visibly change the
  sale-path screen, and RULE 0 forbids a visual downgrade. The right route is the phase-16 low tier:
  `glassAllowed(tier) === false` → solid tint on cheap tablets only. That is a follow-up and needs eyes
  on a tablet.
- Protected files (AnimatedBg, FlyToCart, CursorGlow): not searched into and not touched.

**Mutation check.** The bake's reach was cut from 3σ to 1σ. 3 tests went red: light conservation,
profile tracking, and generated-file sync. After the revert, all 9 were green.

**Gates**
- Scoped `tsc -p`: exit 0. The scoped config was itself proven able to go red by injecting a deliberate
  type error, which gave exit 2.
- `vitest`: baked-glow, motion, pos-offline, surcharge-compliance and payment-drift (the three tests
  that read the terminal page source) passed 97 of 97.
- `eslint`: 0 errors. The 8 warnings were already there.
- `canon-rail-guard --working-tree`: pass.
- `npm run build`: not run. The pre-push hook did not run, because nothing was pushed.

**Not done, and why**
- No browser check. Before trusting "looks as good or better", someone must eyeball the POS login,
  POS shell, `/pos` (closed and open), the terminal register-closed gate and the Reels history tab on a
  real tablet.
- The low-tier glass swap on the terminal panels: needs a visual decision on the sale screen.
- The 3 static orbs: they are not animated, so the cost is one paint. They are cheap to convert with
  the same tool if wanted.
