// FIX-SWEEP-B (20 Dec 2026) — /profile was the one light-theme screen in a dark app, with two identical red
// "Sign out" buttons side by side. Source rail (client page, no render harness): the light palette is gone
// from the account screens, and both sign-out actions still exist but are told apart.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const src = (p: string) => readFileSync(join(__dirname, '..', '..', p), 'utf8')
  .replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

const FILES = ['app/profile/page.tsx', 'app/profile/devices/page.tsx', 'components/security/PasskeyPanel.tsx', 'components/security/MfaPanel.tsx']

describe.each(FILES)('%s uses the dark palette', f => {
  const s = src(f)
  it.each(['#f7f7f5', '#fafaf8', 'rgba(0,0,0,', 'text-[#1a1a16]', 'rgba(26,26,22', '#fff8f8', 'bg-red-50 '])('no light-theme token %s', tok => {
    expect(s.includes(tok)).toBe(false)
  })
  it('bg-white only on the QR code (it must stay scannable)', () => {
    const hits = s.split('\n').filter(l => l.includes('bg-white'))
    expect(hits.every(l => l.includes('QR code'))).toBe(true)
  })
})

describe('profile sign-out buttons', () => {
  const s = src('app/profile/page.tsx')
  it('keeps both actions', () => {
    expect(s).toContain("await supabase.auth.signOut({ scope: 'local' });")
    expect(s).toContain("await supabase.auth.signOut({ scope: 'global' });")
  })
  it('labels them differently and confirms the everywhere one', () => {
    expect(s).toContain("'Sign out of this device'")
    expect(s).toContain('Sign out everywhere…')
    expect(s).toMatch(/onClick=\{\(\) => setConfirmAll\(true\)\}/)
    expect(s).toMatch(/onClick=\{handleSignOutAllDevices\}[\s\S]{0,400}Yes, sign out everywhere/)
  })
})
