import { describe, it, expect } from 'vitest'
import { isRpcMissing, sessionsToView, sightingsToView } from './sessions'

const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'

describe('isRpcMissing — "DDL not applied" is not the same as "broken"', () => {
  it('recognises PostgREST and Postgres "no such function"', () => {
    expect(isRpcMissing({ code: 'PGRST202', message: 'x' })).toBe(true)
    expect(isRpcMissing({ code: '42883', message: 'x' })).toBe(true)
    expect(isRpcMissing({ message: 'Could not find the function public.aria_list_user_sessions' })).toBe(true)
  })
  it('a permission or network error is NOT "missing"', () => {
    expect(isRpcMissing({ code: '42501', message: 'permission denied' })).toBe(false)
    expect(isRpcMissing(null)).toBe(false)
  })
})

describe('sessionsToView', () => {
  it('marks the current session, masks the IP, reads refreshed_at as UTC', () => {
    const v = sessionsToView([
      { id: 's1', created_at: '2026-12-01T00:00:00Z', updated_at: null, refreshed_at: '2026-12-19T01:02:03', not_after: null, aal: 'aal2', user_agent: UA_IPHONE, ip: '203.0.113.9' },
      { id: 's2', created_at: '2026-12-02T00:00:00Z', updated_at: null, refreshed_at: 'garbage', not_after: null, aal: 'aal1', user_agent: null, ip: null },
    ], 's1')
    expect(v[0]).toMatchObject({ current: true, strong: true, ip_masked: '203.0.113.x', last_active: '2026-12-19T01:02:03.000Z' })
    expect(v[0].device).toMatch(/iOS/)
    expect(v[1]).toMatchObject({ current: false, strong: false, ip_masked: null, last_active: '2026-12-02T00:00:00Z' })
  })
})

describe('sightingsToView', () => {
  it('one row per device+place, newest last-seen, oldest first-seen, never revocable', () => {
    const dev = { kind: 'phone', os: 'iOS', browser: 'Safari' }
    const v = sightingsToView([
      { created_at: '2026-12-19T00:00:00Z', ip_address: '203.0.113.9', metadata: { device_key: 'a', location_key: 'AU|VIC', device: dev, geo: { region: 'VIC', country: 'AU' } } },
      { created_at: '2026-12-10T00:00:00Z', ip_address: '203.0.113.9', metadata: { device_key: 'a', location_key: 'AU|VIC', device: dev, geo: { region: 'VIC', country: 'AU' } } },
      { created_at: '2026-12-05T00:00:00Z', ip_address: null, metadata: { device_key: '' } },
    ])
    expect(v).toHaveLength(1)
    expect(v[0]).toMatchObject({ session_id: null, last_active: '2026-12-19T00:00:00Z', first_seen: '2026-12-10T00:00:00Z', location: 'VIC, AU' })
  })
})
