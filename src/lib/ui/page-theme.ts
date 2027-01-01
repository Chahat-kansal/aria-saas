/**
 * CANOPY-AIR-2 — light or dark, for one page. The Till (`pos_theme`) and the dashboard (`aria-theme`) each keep their own choice on a device,
 * as before. Inside Canopy's light design (founder, 2 Jan 2027: "yes for the light pages") a page starts light, and a choice made there is kept
 * for Canopy alone: nothing outside Canopy changes, and Forest and Ribbons show pages the way they always did.
 */
import { inCanopyWindow } from '@/lib/canopy/in-window'
import { readLook, themeOf } from '@/lib/canopy/themes'

export type PageTheme = 'light' | 'dark'
export type ThemeKey = 'pos_theme' | 'aria-theme'
const LOOK_KEY = 'canopy.look'
const get = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
/** This page is in a window of Canopy, and Canopy wears one of its light looks. */
export const inLightCanopy = () => inCanopyWindow() && !!themeOf(readLook(get(LOOK_KEY)).theme).air
/** Where this page keeps its choice. */
export const themeKey = (k: ThemeKey): string => (inLightCanopy() ? 'canopy.' + k : k)
/** The choice, or null when none was made. In the light Canopy that is light. */
export function savedTheme(k: ThemeKey): PageTheme | null {
  const light = inLightCanopy(), v = get(light ? 'canopy.' + k : k)
  return v === 'light' || v === 'dark' ? v : light ? 'light' : null
}
