import { describe, it, expect } from 'vitest'
import {
  decodeJwtPayload, readAmr, readAal, recentStrongAuth, sessionSatisfiesMfa, countVerifiedFactors,
  allowedStepUpMethods, safeRedirectPath, STEPUP_MAX_AGE_SEC,
} from './strong-auth'

function jwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${b64({ alg: 'HS256' })}.${b64(payload)}.sig`
}

describe('decodeJwtPayload', () => {
  it('reads base64url claims', () => {
    const c = decodeJwtPayload(jwt({ aal: 'aal2', amr: [{ method: 'totp', timestamp: 5 }] }))
    expect(c?.aal).toBe('aal2')
    expect(readAmr(c)).toEqual([{ method: 'totp', timestamp: 5 }])
  })
  it('returns null on garbage, never throws', () => {
    expect(decodeJwtPayload('')).toBeNull()
    expect(decodeJwtPayload('a.b')).toBeNull()
    expect(decodeJwtPayload('a.!!!.c')).toBeNull()
  })
  it('readAal rejects unknown values', () => {
    expect(readAal({ aal: 'aal3' })).toBeNull()
    expect(readAal(null)).toBeNull()
  })
})

describe('sessionSatisfiesMfa — the middleware gate', () => {
  it('no verified factor → never challenged (MFA is optional)', () => {
    expect(sessionSatisfiesMfa({ aal: 'aal1', amr: [{ method: 'password', timestamp: 1 }] }, 0)).toBe(true)
  })
  it('enrolled + password-only aal1 session → challenged', () => {
    expect(sessionSatisfiesMfa({ aal: 'aal1', amr: [{ method: 'password', timestamp: 1 }] }, 1)).toBe(false)
  })
  it('enrolled + aal2 → through', () => {
    expect(sessionSatisfiesMfa({ aal: 'aal2', amr: [] }, 1)).toBe(true)
  })
  it('enrolled + passkey sign-in → through (phishing-resistant beats password+code)', () => {
    expect(sessionSatisfiesMfa({ aal: 'aal1', amr: [{ method: 'passkey', timestamp: 1 }] }, 2)).toBe(true)
  })
  it('enrolled + email OTP / magic link / oauth → still challenged', () => {
    for (const m of ['otp', 'magiclink', 'oauth', 'recovery']) {
      expect(sessionSatisfiesMfa({ aal: 'aal1', amr: [{ method: m, timestamp: 1 }] }, 1)).toBe(false)
    }
  })
  it('unreadable claims with a verified factor → challenged (fails closed)', () => {
    expect(sessionSatisfiesMfa(null, 1)).toBe(false)
  })
})

describe('countVerifiedFactors', () => {
  it('counts only verified — an abandoned enrolment never locks anyone out', () => {
    expect(countVerifiedFactors([{ status: 'verified' }, { status: 'unverified' }])).toBe(1)
    expect(countVerifiedFactors(undefined)).toBe(0)
  })
})

describe('recentStrongAuth — step-up freshness', () => {
  const now = 1_000_000
  it('accepts a TOTP verified inside the window', () => {
    expect(recentStrongAuth([{ method: 'totp', timestamp: now - 30 }], now)?.method).toBe('totp')
  })
  it('rejects a strong method older than the window', () => {
    expect(recentStrongAuth([{ method: 'totp', timestamp: now - STEPUP_MAX_AGE_SEC - 1 }], now)).toBeNull()
  })
  it('rejects a fresh PASSWORD — password is never strong', () => {
    expect(recentStrongAuth([{ method: 'password', timestamp: now }], now)).toBeNull()
  })
  it('accepts passkey and picks the newest strong entry', () => {
    const r = recentStrongAuth([{ method: 'totp', timestamp: now - 100 }, { method: 'passkey', timestamp: now - 5 }], now)
    expect(r?.method).toBe('passkey')
  })
  it('rejects a timestamp far in the future (forged/skewed)', () => {
    expect(recentStrongAuth([{ method: 'passkey', timestamp: now + 3600 }], now)).toBeNull()
  })
})

describe('allowedStepUpMethods — password withheld once something stronger exists', () => {
  it('nothing enrolled → password', () => {
    expect(allowedStepUpMethods({ verifiedTotp: 0, passkeys: 0 })).toEqual(['password'])
  })
  it('TOTP enrolled → totp only, no password', () => {
    expect(allowedStepUpMethods({ verifiedTotp: 1, passkeys: 0 })).toEqual(['totp'])
  })
  it('passkey + TOTP → passkey first, then totp, no password', () => {
    expect(allowedStepUpMethods({ verifiedTotp: 2, passkeys: 1 })).toEqual(['passkey', 'totp'])
  })
})

describe('safeRedirectPath', () => {
  it('keeps same-site paths, refuses absolute and protocol-relative URLs', () => {
    expect(safeRedirectPath('/dashboard/pos')).toBe('/dashboard/pos')
    expect(safeRedirectPath('https://evil.example')).toBe('/dashboard')
    expect(safeRedirectPath('//evil.example')).toBe('/dashboard')
    expect(safeRedirectPath('/\\evil.example')).toBe('/dashboard')
    // EXTERNAL-1 — a browser drops the tab, leaving //evil.example
    expect(safeRedirectPath('/\t/evil.example')).toBe('/dashboard')
    expect(safeRedirectPath(null)).toBe('/dashboard')
  })
})
