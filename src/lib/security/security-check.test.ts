import { describe, it, expect } from 'vitest'
import { buildSecurityChecks, overallStatus, type SecurityFacts } from './security-check'

const good: SecurityFacts = {
  mfaVerifiedFactors: 1, devices: { count: 2, source: 'sightings' }, recentSignIns: [], team: [{ role: 'manager' }],
  connectedApps: [{ name: 'Gmail', status: 'connected' }], liveShareLinks: 1, recentExports30d: 0,
  capabilities: { web_search: true, voice: true, connectors: true, artifacts: true, sharing: true, browser_helper: false },
}

describe('PARITY-14+15 P2 — security check', () => {
  it('all good → ok', () => { expect(overallStatus(buildSecurityChecks(good))).toBe('ok') })
  it('2FA off → attention with a fix link', () => {
    const c = buildSecurityChecks({ ...good, mfaVerifiedFactors: 0 }).find(x => x.id === 'mfa')!
    expect(c.status).toBe('attention'); expect(c.fix?.href).toBe('/profile')
  })
  it('a failed read is UNKNOWN, never a green tick', () => {
    const checks = buildSecurityChecks({ ...good, mfaVerifiedFactors: null, connectedApps: null })
    expect(checks.find(x => x.id === 'mfa')!.status).toBe('unknown')
    expect(checks.find(x => x.id === 'apps')!.status).toBe('unknown')
    expect(overallStatus(checks)).toBe('unknown')
  })
  it('a connector needing reconnection is flagged', () => {
    expect(buildSecurityChecks({ ...good, connectedApps: [{ name: 'Xero', status: 'token_expired' }] }).find(x => x.id === 'apps')!.status).toBe('attention')
  })
})
