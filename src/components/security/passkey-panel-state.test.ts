// FIX-SWEEP-B (20 Dec 2026) — Passkeys used to show "OFF" next to a disabled "Add passkey" button whenever the
// Supabase project setting was off (a "coming soon" stub). The code is built (AUTH-HARDEN-1); only the setting is
// missing. (1) listMyPasskeys now hands the screen the error code, so 'passkey_disabled' is told apart from a real
// failure; (2) the panel shows "available once switched on" with no button, and never renders a disabled Add.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const list = vi.fn()
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { passkey: { list: (...a: unknown[]) => list(...a) } } } }))
import { listMyPasskeys, passkeyErrorCode } from '@/lib/auth/passkey-client'

describe('listMyPasskeys carries the error code', () => {
  it('passkey_disabled → ok:false with code', async () => {
    list.mockResolvedValueOnce({ data: null, error: { code: 'passkey_disabled', message: 'x' } })
    const r = await listMyPasskeys()
    expect(r.ok).toBe(false)
    if (!r.ok) { expect(r.code).toBe('passkey_disabled'); expect(r.message).toMatch(/not switched on/) }
  })
  it('a list comes back as data', async () => {
    list.mockResolvedValueOnce({ data: [{ id: 'p1' }], error: null })
    const r = await listMyPasskeys()
    expect(r.ok && r.data.length).toBe(1)
  })
  it('passkeyErrorCode ignores non-strings', () => {
    expect(passkeyErrorCode({ code: 42 })).toBeUndefined()
    expect(passkeyErrorCode(null)).toBeUndefined()
  })
})

describe('PasskeyPanel never shows a button that cannot work', () => {
  const src = readFileSync(join(__dirname, 'PasskeyPanel.tsx'), 'utf8')
  it('switches on the code, not the English message', () => {
    expect(src).toContain("r.code === 'passkey_disabled'")
  })
  it('Add passkey renders only when it can work', () => {
    expect(src).toMatch(/\{loaded && supported && !unavailable && \(\s*<button onClick=\{add\} disabled=\{busy\}/)
    expect(src).not.toMatch(/disabled=\{busy \|\| !supported \|\| !!unavailable\}/)
  })
  it('the switched-off state says it is built and how to stay safe meanwhile', () => {
    expect(src).toContain('NOT AVAILABLE YET')
    expect(src).toMatch(/available here once it is switched on for Aria/)
  })
})
