import { describe, it, expect } from 'vitest'
import { describeAudit, describeActivityLog, mergeFeed, resolveWho, type AuditRow } from './activity-feed'

const OWNER = 'owner-1'
const team = new Map([['mgr-1', 'Priya (manager)']])
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const row = (o: Partial<AuditRow>): AuditRow => ({
  id: '1', user_id: OWNER, action: 'business.switched', resource_type: 'business', resource_id: null,
  ip_address: null, user_agent: null, metadata: {}, created_at: '2026-12-19T01:00:00Z', ...o,
})

describe('resolveWho', () => {
  it('owner → You, team → name, unknown → never a guessed name', () => {
    expect(resolveWho(OWNER, OWNER, team)).toBe('You')
    expect(resolveWho('mgr-1', OWNER, team)).toBe('Priya (manager)')
    expect(resolveWho('stranger', OWNER, team)).toBe('Someone (account not on your team list)')
    expect(resolveWho(null, OWNER, team)).toBe('Aria / system')
  })
})

describe('describeAudit', () => {
  it('new-device sign-in reads plainly, is flagged, shows device/place/masked IP', () => {
    const f = describeAudit(row({
      action: 'auth.session_seen', user_agent: UA, ip_address: '198.51.100.9',
      metadata: { verdict: 'new_device_and_location', geo: { city: 'Lagos', region: 'LA', country: 'NG' } },
    }), OWNER, team)
    expect(f.what).toBe('Signed in from a new device in a new region')
    expect(f.category).toBe('sign_in')
    expect(f.flagged).toBe(true)
    expect(f.where).toBe('Safari on iOS (phone) · Lagos, LA, NG · IP 198.51.100.x')
    expect(f.where).not.toContain('198.51.100.9')
  })
  it('export by a manager, large + out of hours', () => {
    const f = describeAudit(row({
      user_id: 'mgr-1', action: 'data.exported', resource_type: 'customers',
      metadata: { export_kind: 'customers', row_count: 1240, source: 'Customers CSV download', flags: ['large', 'outside_trading_hours'], client_reported: true },
    }), OWNER, team)
    expect(f.who).toBe('Priya (manager)')
    expect(f.what).toBe('Exported 1,240 customer records — Customers CSV download (outside trading hours) · reported by the browser')
    expect(f.category).toBe('export')
    expect(f.flagged).toBe(true)
  })
  it('unflagged small export', () => {
    const f = describeAudit(row({ action: 'data.exported', metadata: { export_kind: 'staff', row_count: 1, flags: [] } }), OWNER, team)
    expect(f.what).toBe('Exported 1 staff record')
    expect(f.flagged).toBe(false)
  })
  it('no geo / ip / ua → where is null, never invented', () => {
    expect(describeAudit(row({}), OWNER, team).where).toBeNull()
  })
})

describe('describeActivityLog + mergeFeed', () => {
  it('operations rows read plainly and merge newest-first', () => {
    const op = describeActivityLog({ id: '9', action_type: 'register_opened', description: null, metadata: {}, created_at: '2026-12-19T02:00:00Z' })
    expect(op.what).toBe('Opened the register')
    const a = describeAudit(row({}), OWNER, team)
    expect(mergeFeed([a], [op], 10).map(i => i.id)).toEqual(['o:9', 'a:1'])
    expect(mergeFeed([a], [op], 1)).toHaveLength(1)
  })
})
