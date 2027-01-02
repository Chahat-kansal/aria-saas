import { afterEach, describe, expect, it, vi } from 'vitest'
import { savedTheme, themeKey } from './page-theme'
const at = (where: 'tab' | 'canopy', saved: Record<string, string>) => {
  const self = {}, top = where === 'tab' ? self : {}
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved[k] ?? null })
  vi.stubGlobal('window', Object.assign(self, { self, top, parent: { location: { pathname: '/canopy' } } }))
}
afterEach(() => vi.unstubAllGlobals())
describe('light or dark, for one page', () => {
  it('in a tab of its own it is the owner’s choice, and nothing when none was made', () => { at('tab', { pos_theme: 'dark' }); expect(savedTheme('pos_theme')).toBe('dark'); expect(savedTheme('aria-theme')).toBeNull(); expect(themeKey('pos_theme')).toBe('pos_theme') })
  it('in the light Canopy it is light, whatever the tab has, and a choice made there is kept there', () => { at('canopy', { pos_theme: 'dark' }); expect(savedTheme('pos_theme')).toBe('light'); expect(themeKey('pos_theme')).toBe('canopy.pos_theme'); at('canopy', { pos_theme: 'light', 'canopy.pos_theme': 'dark' }); expect(savedTheme('pos_theme')).toBe('dark') })
  it('with Forest the page is as the owner set it', () => { at('canopy', { 'canopy.look': '{"theme":"forest","v":2}', 'aria-theme': 'dark' }); expect(savedTheme('aria-theme')).toBe('dark'); expect(themeKey('aria-theme')).toBe('aria-theme') })
})
