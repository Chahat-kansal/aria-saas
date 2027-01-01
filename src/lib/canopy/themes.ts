/** CANOPY-OS-1 — a theme is a picture and a handful of colours. Nothing in the desktop names a colour itself, so a new theme is a new entry here. */
export interface CanopyTheme { id: string; name: string; art: string; soft: string; dock: 'bottom' | 'left'; /** What Aria's pages wear inside the windows. */ tone: 'dark' | 'light'; /** The light glass design: side menu, greeting, round windows, drawn icons. */ air?: boolean; vars: Record<string, string> }
export const THEMES: CanopyTheme[] = [
  { id: 'aurora', name: 'Lilac', art: '/canopy/aurora.webp', soft: '/canopy/aurora-soft.webp', dock: 'bottom', tone: 'light', air: true,
    vars: { '--c-deep': '#ebe5f8', '--c-glass': 'rgba(255,255,255,.72)', '--c-solid': '#fbfaff', '--c-edge': 'rgba(255,255,255,.95)', '--c-ink': '#221b3a', '--c-soft': '#5b5377', '--c-hot': '#7245dc', '--c-hot-ink': '#ffffff', '--c-cool': '#6a3fd0', '--c-orb2': '#f39a6b' } },
  { id: 'mint', name: 'Mint', art: '/canopy/mint.webp', soft: '/canopy/mint-soft.webp', dock: 'bottom', tone: 'light', air: true,
    vars: { '--c-deep': '#e6eff9', '--c-glass': 'rgba(255,255,255,.74)', '--c-solid': '#fafdff', '--c-edge': 'rgba(255,255,255,.95)', '--c-ink': '#0f2430', '--c-soft': '#4a606d', '--c-hot': '#0b7d7b', '--c-hot-ink': '#ffffff', '--c-cool': '#08716f', '--c-orb2': '#7fa6f5' } },
  { id: 'forest', name: 'Forest', art: '/canopy/forest.webp', soft: '/canopy/forest-soft.webp', dock: 'bottom', tone: 'dark',
    vars: { '--c-deep': '#0a1020', '--c-glass': 'rgba(18,24,42,.78)', '--c-solid': '#141b30', '--c-edge': 'rgba(190,210,255,.18)', '--c-ink': '#f4f3fb', '--c-soft': '#b9bfd6', '--c-hot': '#ff7f6e', '--c-hot-ink': '#2a0d0c', '--c-cool': '#5fe0d0', '--c-orb2': '#9a6bff' } },
  { id: 'ribbons', name: 'Ribbons', art: '/canopy/ribbons.webp', soft: '/canopy/ribbons-soft.webp', dock: 'left', tone: 'light',
    vars: { '--c-deep': '#0c0714', '--c-glass': 'rgba(255,250,252,.93)', '--c-solid': '#fdf9fb', '--c-edge': 'rgba(255,255,255,.55)', '--c-ink': '#21142e', '--c-soft': '#5f506d', '--c-hot': '#5a2ea6', '--c-hot-ink': '#ffffff', '--c-cool': '#a8336f', '--c-orb2': '#ff8a5c' } },
]
/** What a page needs to be light with a look: one object per look, so an open window is only dressed again when the look changes. */
const inks = new Map<string, { accent: string; ink: string; base: string }>()
export const inkOf = (t: CanopyTheme) => { let i = inks.get(t.id); if (!i) inks.set(t.id, i = { accent: t.vars['--c-hot'], ink: t.vars['--c-ink'], base: t.id === 'mint' ? '#f4f9fc' : '#f8f6fd' }); return i }
export const themeOf = (id: string | null | undefined) => THEMES.find(t => t.id === id) ?? THEMES[0]
export type Effects = 'auto' | 'full' | 'light'
export interface Look { theme: string; dock: 'theme' | 'bottom' | 'left'; big: boolean; effects: Effects; /** 2: picked since the light glass design came. Anything older starts on it once; Forest and Ribbons are still there to pick. */ v: 2 }
export const LOOK: Look = { theme: 'aurora', dock: 'theme', big: false, effects: 'auto', v: 2 }
export function readLook(raw: string | null): Look {
  try { const l = JSON.parse(raw ?? '{}') as Partial<Look>; return { v: 2, theme: l.v === 2 ? themeOf(l.theme).id : LOOK.theme, dock: l.dock === 'bottom' || l.dock === 'left' ? l.dock : 'theme', big: l.big === true, effects: l.effects === 'full' || l.effects === 'light' ? l.effects : 'auto' } } catch { return LOOK }
}
/** True when frames take too long to draw with everything on. Judged on the middle one, so one hiccup does not count. */
export const tooSlow = (gaps: number[]) => gaps.length >= 20 && [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] > 26
