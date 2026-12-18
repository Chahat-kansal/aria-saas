// FEEL-1 move 17 — the orbs that used to carry a large animated `filter: blur(...)`, recorded exactly
// as they were written (size, colour, peak alpha, blur σ). `scripts/bake-glows.ts` turns these into
// static gradients in `baked-glows.generated.ts`; `baked-glow.test.ts` fails if the two ever drift.
import type { GlowSource } from './baked-glow'

export const GLOW_SOURCES = {
  /** POSShell — 500px violet, blur(120px), orb-breathe 4s */
  posShellViolet: { size: 500, rgb: [139, 92, 246], alpha: 0.12, blur: 120 },
  /** POSShell — 400px cyan, blur(100px), orb-breathe 5s */
  posShellCyan: { size: 400, rgb: [8, 145, 178], alpha: 0.1, blur: 100 },
  /** POSShell — 450px violet, blur(80px), orb-breathe 6s */
  posShellVioletSoft: { size: 450, rgb: [139, 92, 246], alpha: 0.08, blur: 80 },
  /** POSUserLogin — 400px violet, blur(80px), orb-pulse-0 (both screens) */
  posLoginViolet: { size: 400, rgb: [139, 92, 246], alpha: 0.15, blur: 80 },
  /** POSUserLogin — 300px indigo, blur(60px), orb-pulse-1 */
  posLoginIndigo: { size: 300, rgb: [99, 102, 241], alpha: 0.12, blur: 60 },
  /** /pos register closed — 400px blue, blur(60px), orb-pulse-0 */
  registerBlue: { size: 400, rgb: [0, 106, 255], alpha: 0.12, blur: 60 },
  /** /pos register closed — 300px indigo, blur(50px), orb-pulse-1 */
  registerIndigo: { size: 300, rgb: [99, 102, 241], alpha: 0.15, blur: 50 },
  /** /pos register closed — 250px violet, blur(40px), orb-pulse-2 */
  registerViolet: { size: 250, rgb: [139, 92, 246], alpha: 0.1, blur: 40 },
  /** /pos register open — 300px blue, blur(60px), orb-pulse-0, fixed */
  registerOpenBlue: { size: 300, rgb: [0, 106, 255], alpha: 0.08, blur: 60 },
  /** terminal session gate — 400px teal, blur(80px), pos-orb-breathe 4s */
  terminalTeal: { size: 400, rgb: [20, 184, 166], alpha: 0.12, blur: 80 },
  /** Reels history — 460px solid #2D5240 disc, blur(100px), blob-1 22s drift */
  reelsForest: { size: 460, rgb: [45, 82, 64], alpha: 1, blur: 100, shape: 'disc' },
  /** Reels history — 340px solid #7FB897 disc, blur(100px), blob-2 28s drift */
  reelsSage: { size: 340, rgb: [127, 184, 151], alpha: 1, blur: 100, shape: 'disc' },
} satisfies Record<string, GlowSource>

export type GlowName = keyof typeof GLOW_SOURCES
