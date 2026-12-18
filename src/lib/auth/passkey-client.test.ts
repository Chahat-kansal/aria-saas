import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
import { describePasskeyError } from './passkey-client'

describe('describePasskeyError', () => {
  it('maps the documented codes to plain English', () => {
    expect(describePasskeyError({ code: 'passkey_disabled' })).toMatch(/not switched on/)
    expect(describePasskeyError({ code: 'webauthn_challenge_expired' })).toMatch(/too long/)
    expect(describePasskeyError({ code: 'too_many_passkeys' })).toMatch(/Remove one/)
  })
  it('a wrong-domain failure tells the owner to check the address bar (phishing tell)', () => {
    expect(describePasskeyError({ code: 'ERROR_INVALID_RP_ID' })).toMatch(/ariaos\.site/)
  })
  it('unknown codes never leak raw codes', () => {
    const t = describePasskeyError({ code: 'weird_internal_thing' })
    expect(t).not.toMatch(/weird/)
  })
})
