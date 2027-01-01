import { describe, it, expect } from 'vitest'
import { readdirSync } from 'fs'
import { showFloatingAria } from './floating-aria-visibility'

describe('floating Aria button visibility', () => {
  it('shows inside the owner workspace', () => {
    for (const p of ['/dashboard', '/dashboard/staff/roster', '/owner/decisions', '/profile', '/settings/x', '/admin'])
      expect(showFloatingAria(p), p).toBe(true)
  })
  it('keeps every original exclusion', () => {
    for (const p of ['/', '/pos', '/pos/terminal', '/login', '/signup', '/staff/login', '/dashboard/ask-aria'])
      expect(showFloatingAria(p), p).toBe(false)
  })
  it('hides on customer, staff and public pages (the 19 Dec bug)', () => {
    for (const p of ['/sip-ff5055', '/sip-ff5055/menu', '/inventory/sip-ff5055', '/kiosk', '/pricing', '/book/x', '/community', '/community/sip-ff5055', '/staff/portal'])
      expect(showFloatingAria(p), p).toBe(false)
  })
  it('not on the phone home screen, where Aria has her own icon; still on the owner app', () => {
    expect(showFloatingAria('/owner/sip-ff5055/phone')).toBe(false)
    expect(showFloatingAria('/owner/sip-ff5055')).toBe(true)
  })
  it('every real top-level route folder is classified (new folders must be added on purpose)', () => {
    const dirs = readdirSync('src/app', { withFileTypes: true })
      .filter(d => d.isDirectory() && !d.name.startsWith('[') && !d.name.startsWith('('))
      .map(d => d.name)
    expect(dirs.length).toBeGreaterThan(30)
    const unknown = dirs.filter(d => showFloatingAria('/' + d) && !['admin', 'api', 'auth', 'billing', 'bottletest', 'businesses', 'community', 'dashboard', 'dev', 'inngest', 'monitoring', 'onboarding', 'owner', 'profile', 'security', 'staff', 'visa'].includes(d))
    expect(unknown).toEqual([])
  })
})
