/** CANOPY-OS-1 — a theme is a picture and a handful of colours. Nothing in the desktop names a colour itself, so a new theme is a new entry here. */
export interface CanopyTheme { id: string; name: string; art: string; soft: string; dock: 'bottom' | 'left'; /** What Aria's pages wear inside the windows. */ tone: 'dark' | 'light'; vars: Record<string, string> }
export const THEMES: CanopyTheme[] = [
  { id: 'forest', name: 'Forest', art: '/canopy/forest.webp', soft: '/canopy/forest-soft.webp', dock: 'bottom', tone: 'dark',
    vars: { '--c-deep': '#0a1020', '--c-glass': 'rgba(18,24,42,.78)', '--c-solid': '#141b30', '--c-edge': 'rgba(190,210,255,.18)', '--c-ink': '#f4f3fb', '--c-soft': '#b9bfd6', '--c-hot': '#ff7f6e', '--c-hot-ink': '#2a0d0c', '--c-cool': '#5fe0d0', '--c-orb2': '#9a6bff' } },
  { id: 'ribbons', name: 'Ribbons', art: '/canopy/ribbons.webp', soft: '/canopy/ribbons-soft.webp', dock: 'left', tone: 'light',
    vars: { '--c-deep': '#0c0714', '--c-glass': 'rgba(255,250,252,.93)', '--c-solid': '#fdf9fb', '--c-edge': 'rgba(255,255,255,.55)', '--c-ink': '#21142e', '--c-soft': '#5f506d', '--c-hot': '#5a2ea6', '--c-hot-ink': '#ffffff', '--c-cool': '#a8336f', '--c-orb2': '#ff8a5c' } },
]
export const themeOf = (id: string | null | undefined) => THEMES.find(t => t.id === id) ?? THEMES[0]
export type Effects = 'auto' | 'full' | 'light'
export interface Look { theme: string; dock: 'theme' | 'bottom' | 'left'; big: boolean; effects: Effects }
export const LOOK: Look = { theme: 'forest', dock: 'theme', big: false, effects: 'auto' }
export function readLook(raw: string | null): Look {
  try { const l = JSON.parse(raw ?? '{}') as Partial<Look>; return { theme: themeOf(l.theme).id, dock: l.dock === 'bottom' || l.dock === 'left' ? l.dock : 'theme', big: l.big === true, effects: l.effects === 'full' || l.effects === 'light' ? l.effects : 'auto' } } catch { return LOOK }
}
/** True when frames take too long to draw with everything on. Judged on the middle one, so one hiccup does not count. */
export const tooSlow = (gaps: number[]) => gaps.length >= 20 && [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] > 26
