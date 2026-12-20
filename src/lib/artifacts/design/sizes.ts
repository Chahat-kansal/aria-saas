// PARITY-7 P1/P2 (C6, C9, D6) — one design, every print and platform size. Pure; no I/O.
//
// A poster is designed on A3 (297 mm wide) and a menu on A4 (210 mm wide); a reel on a 1080 px canvas.
// For any other size the page is ZOOMED to the new width and given the new canvas height, so the same
// design reflows rather than being re-written (no model call; the figures are the same ledger values).

import { ARTIFACT_SIZES, type ArtifactLayout, type ArtifactSize, type ArtifactSpec } from '../types'

const PX_PER_MM = 96 / 25.4
export const REEL_SECONDS = 15
export const REEL_DEFAULT_SIZE: ArtifactSize = 'ig_story'

/** The width (px) each layout is designed at. */
function designWidthPx(layout: ArtifactLayout): number {
  if (layout === 'reel') return 1080
  if (layout === 'menu') return 210 * PX_PER_MM
  return 297 * PX_PER_MM // poster
}

export function sizePx(size: ArtifactSize): { width: number; height: number } {
  const s = ARTIFACT_SIZES[size]
  return s.unit === 'px' ? { width: s.w, height: s.h } : { width: Math.round(s.w * PX_PER_MM), height: Math.round(s.h * PX_PER_MM) }
}

/** The size a spec renders at: its own, else the reel default, else none (the layout's @page stands). */
export function effectiveSize(spec: Pick<ArtifactSpec, 'layout' | 'size'>): ArtifactSize | null {
  if (spec.layout !== 'poster' && spec.layout !== 'menu' && spec.layout !== 'reel') return null
  return spec.size ?? (spec.layout === 'reel' ? REEL_DEFAULT_SIZE : null)
}

/** Extra CSS that sets the canvas to the size: @page, zoom, exact height. '' when the default applies. */
export function sizeRules(spec: Pick<ArtifactSpec, 'layout' | 'size'>): string {
  const size = effectiveSize(spec)
  if (!size) return ''
  const s = ARTIFACT_SIZES[size]
  const { width, height } = sizePx(size)
  const zoom = width / designWidthPx(spec.layout)
  const page = s.unit === 'px' ? s.w + 'px ' + s.h + 'px' : s.w + 'mm ' + s.h + 'mm'
  const z = Number(zoom.toFixed(4))
  // Height in the zoomed coordinate space so the canvas is exactly the size once zoomed.
  const h = (height / z).toFixed(1)
  return '@page{size:' + page + ';margin:0}html{zoom:' + z + '}body{margin:0}.page{width:' + (width / z).toFixed(1) + 'px;'
    + (spec.layout === 'menu' ? 'min-height:' : 'height:') + h + 'px;' + (spec.layout === 'menu' ? '' : 'overflow:hidden;') + 'box-sizing:border-box}'
}

/** The viewport to print/screenshot a size at (the in-process and sandbox renderers). */
export function viewportFor(spec: Pick<ArtifactSpec, 'layout' | 'size'>): { width: number; height: number } | null {
  const size = effectiveSize(spec)
  return size ? sizePx(size) : null
}

/* ── reel timing (pure CSS: --t is seconds since start) ───────────────────────────────────────── */

/** Registered --t, animated 0→15 s on a loop for the live preview (no script needed). */
export function reelClockCss(): string {
  return '@property --t{syntax:"<number>";inherits:true;initial-value:0}'
    + ':root{animation:aria-reel-clock ' + REEL_SECONDS + 's linear infinite}@keyframes aria-reel-clock{from{--t:0}to{--t:' + REEL_SECONDS + '}}'
}

/** Scene i of n: fade + rise in over 0.4 s, fade out over 0.4 s; the last scene holds to the end. */
export function sceneWindows(n: number): { start: number; end: number }[] {
  const d = REEL_SECONDS / Math.max(1, n)
  return Array.from({ length: n }, (_, i) => ({ start: +(i * d).toFixed(3), end: i === n - 1 ? REEL_SECONDS + 1 : +((i + 1) * d).toFixed(3) }))
}

export function reelSceneCss(n: number): string {
  return sceneWindows(n).map((w, i) =>
    '.scene.s' + i + '{opacity:clamp(0, min(calc((var(--t) - ' + w.start + ') / .4), calc((' + w.end + ' - var(--t)) / .4)), 1);'
    + 'transform:translateY(calc(clamp(0, calc((' + w.start + ' + .5 - var(--t)) * 2), 1) * 60px))}').join('\n')
}

/** Freeze an animated reel page at time t (seconds) — the still used for PDF/PNG and each video frame. */
export function freezeReelHtml(html: string, t: number): string {
  const style = '<style id="aria-reel-freeze">:root{animation:none!important;--t:' + Math.max(0, Math.min(REEL_SECONDS, t)).toFixed(3) + '}</style>'
  return /<\/head>/i.test(html) ? html.replace(/<\/head>/i, style + '</head>') : style + html
}

/** Frame times for a video at `fps`. */
export function frameTimes(fps: number, seconds = REEL_SECONDS): number[] {
  const n = Math.max(1, Math.round(seconds * fps))
  return Array.from({ length: n }, (_, i) => +(i / fps).toFixed(4))
}
