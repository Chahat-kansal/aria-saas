// BRAIN-8 P2 — the artifact design system: tokens + WCAG contrast. Pure.
//
// House style (CLAUDE.md "Design system"): deep forest #2D5240, sage #7FB897, Fraunces italic for
// titles and totals, Inter body (Outfit as the app's body fallback). Other palettes exist so an owner
// can ask for "warm autumn" or "a 1970s diner" without the page losing legibility: every palette's
// text/background pairs are checked against WCAG 2.x AA (4.5:1 body, 3:1 large) in the tests.

import type { ArtifactTheme } from '../types'

export interface Palette {
  name: ArtifactTheme['palette']
  /** page background */
  paper: string
  /** surface for cards / table stripes */
  surface: string
  /** body text */
  ink: string
  /** secondary text */
  muted: string
  /** headline / brand colour */
  primary: string
  /** accent (rules, chart series 2, highlights) */
  accent: string
  /** text drawn ON primary */
  onPrimary: string
  rule: string
  good: string
  warn: string
  /** chart series, in order */
  series: string[]
  displayFont: string
  bodyFont: string
  /** The one face name Word and PowerPoint take. Absent = the house pair. */
  officeFaces?: { display: string; body: string }
}

const SERIF = "'Fraunces', 'Iowan Old Style', Georgia, 'Times New Roman', serif"
const SANS = "'Inter', 'Outfit', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif"

export const PALETTES: Record<ArtifactTheme['palette'], Palette> = {
  aria: {
    name: 'aria', paper: '#FBFAF6', surface: '#F1F4EF', ink: '#17231C', muted: '#4A5A50', primary: '#2D5240',
    accent: '#7FB897', onPrimary: '#FFFFFF', rule: '#D9E2DA', good: '#2D6A4F', warn: '#8A4B08',
    series: ['#2D5240', '#7FB897', '#B5838D', '#C9A227', '#5B7DB1', '#8C6A4F'], displayFont: SERIF, bodyFont: SANS,
  },
  warm: {
    name: 'warm', paper: '#FFF8F0', surface: '#F7EADB', ink: '#2B1D14', muted: '#5E4636', primary: '#8C3B1F',
    accent: '#D98E3F', onPrimary: '#FFFFFF', rule: '#E8D3BD', good: '#3F6B2A', warn: '#8C3B1F',
    series: ['#8C3B1F', '#D98E3F', '#6B8F71', '#B5838D', '#4F6D8C', '#C9A227'], displayFont: SERIF, bodyFont: SANS,
  },
  mono: {
    name: 'mono', paper: '#FFFFFF', surface: '#F3F3F3', ink: '#111111', muted: '#4D4D4D', primary: '#111111',
    accent: '#7A7A7A', onPrimary: '#FFFFFF', rule: '#DDDDDD', good: '#1F5132', warn: '#7A3B00',
    series: ['#111111', '#7A7A7A', '#B0B0B0', '#3D3D3D', '#5C5C5C', '#CFCFCF'], displayFont: SERIF, bodyFont: SANS,
  },
  bold: {
    name: 'bold', paper: '#FFFFFF', surface: '#EEF2FF', ink: '#0B1020', muted: '#3B4257', primary: '#1D3FD1',
    accent: '#FF5A36', onPrimary: '#FFFFFF', rule: '#D5DBF2', good: '#116B3A', warn: '#A33A12',
    series: ['#1D3FD1', '#FF5A36', '#11A37F', '#F2B705', '#7A3FD1', '#0B1020'], displayFont: SANS, bodyFont: SANS,
  },
  pastel: {
    name: 'pastel', paper: '#FFFDFB', surface: '#F6EEF5', ink: '#2A2333', muted: '#574C63', primary: '#6A4C93',
    accent: '#F2A7C3', onPrimary: '#FFFFFF', rule: '#EADCEA', good: '#2F6B4F', warn: '#8A4B08',
    series: ['#6A4C93', '#F2A7C3', '#8AC6D0', '#F6D186', '#B8E0B8', '#C3AED6'], displayFont: SERIF, bodyFont: SANS,
  },
  retro: {
    name: 'retro', paper: '#FFF4D6', surface: '#FBE3A8', ink: '#2A1A0A', muted: '#5C3F1E', primary: '#B23A2B',
    accent: '#2E7D74', onPrimary: '#FFF4D6', rule: '#E9C987', good: '#2E5E2A', warn: '#B23A2B',
    series: ['#B23A2B', '#2E7D74', '#E3A232', '#5C3F1E', '#8C6A4F', '#2A1A0A'], displayFont: SERIF, bodyFont: SANS,
  },
  night: {
    name: 'night', paper: '#0E1611', surface: '#16221B', ink: '#ECF1EC', muted: '#B5C4B9', primary: '#7FB897',
    accent: '#E6C27A', onPrimary: '#0E1611', rule: '#2A3A31', good: '#9ED3B1', warn: '#F0B37E',
    series: ['#7FB897', '#E6C27A', '#9DB4E0', '#E39AAE', '#C8D6CC', '#F0B37E'], displayFont: SERIF, bodyFont: SANS,
  },
}

/* ── WCAG 2.x contrast ────────────────────────────────────────────────────────────────────────── */

export function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(hex ?? '').trim())
  if (!m) return null
  let h = m[1]!
  if (h.length === 3) h = h.split('').map(c => c + c).join('')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

function lum([r, g, b]: [number, number, number]): number {
  const c = [r, g, b].map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) })
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
}

/** Contrast ratio 1–21; null when either colour is not a hex. */
export function contrastRatio(a: string, b: string): number | null {
  const pa = parseHex(a), pb = parseHex(b)
  if (!pa || !pb) return null
  const [l1, l2] = [lum(pa), lum(pb)].sort((x, y) => y - x) as [number, number]
  return (l1 + 0.05) / (l2 + 0.05)
}

/** FREE-DESIGN-1 — the colours and faces a page was designed in, so its charts, Word and PowerPoint files match it. */
export interface CustomLook { paper: string; ink: string; primary: string; accent: string; display: string | null; body: string | null }
const mix = (a: string, b: string, t: number) => { const x = parseHex(a)!, y = parseHex(b)!; return '#' + x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, '0')).join('') }
function customPalette(base: Palette, c: CustomLook): Palette {
  const face = (f: string | null, d: string) => (f ? "'" + f + "', " + d : d)
  return { ...base, paper: c.paper, ink: c.ink, primary: c.primary, accent: c.accent, surface: mix(c.paper, c.ink, 0.05), muted: mix(c.ink, c.paper, 0.25), rule: mix(c.paper, c.ink, 0.18),
    onPrimary: (contrastRatio('#FFFFFF', c.primary) ?? 0) >= (contrastRatio('#111111', c.primary) ?? 0) ? '#FFFFFF' : '#111111',
    series: [c.primary, c.accent, mix(c.primary, c.paper, 0.45), mix(c.accent, c.ink, 0.35), mix(c.primary, c.accent, 0.5), mix(c.ink, c.paper, 0.4)],
    displayFont: face(c.display, base.displayFont), bodyFont: face(c.body, base.bodyFont), officeFaces: { display: c.display ?? 'Inter', body: c.body ?? 'Inter' } }
}

export const AA_BODY = 4.5
export const AA_LARGE = 3

/**
 * The palette a theme resolves to. An owner/model-chosen accent is used only if it is a real hex
 * AND clears 3:1 on the paper (it is used for large text, rules and chart marks); otherwise the
 * palette's own accent stays. Returns the reason, so the check can report it.
 */
export function resolvePalette(theme: Pick<ArtifactTheme, 'palette' | 'accent' | 'custom'>): { palette: Palette; accentRejected: string | null } {
  const base = PALETTES[theme.palette] ?? PALETTES.aria
  if (theme.custom) return { palette: customPalette(base, theme.custom), accentRejected: null }
  if (!theme.accent) return { palette: base, accentRejected: null }
  const ratio = contrastRatio(theme.accent, base.paper)
  if (ratio === null) return { palette: base, accentRejected: 'accent ' + theme.accent + ' is not a colour' }
  if (ratio < AA_LARGE) return { palette: base, accentRejected: 'accent ' + theme.accent + ' has ' + ratio.toFixed(2) + ':1 contrast on the page (needs 3:1)' }
  return { palette: { ...base, accent: theme.accent.startsWith('#') ? theme.accent : '#' + theme.accent }, accentRejected: null }
}

export const FONT_LINK = 'https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400..700;1,9..144,400..700&family=Inter:wght@400;500;600;700&display=swap'
