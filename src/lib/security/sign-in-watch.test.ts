import { describe, it, expect, vi } from 'vitest'
import {
  parseDevice, deviceKey, readGeo, locationKey, classifySighting, maskIp, processSighting,
  buildAlertCopy, type SightingDeps,
} from './sign-in-watch'

const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const CHROME_WIN_NEWER = CHROME_WIN.replace('131.0.0.0', '133.0.0.0')
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const EDGE_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'

function hdrs(o: Record<string, string>) { return new Headers(o) }
const MEL = { 'x-vercel-ip-country': 'AU', 'x-vercel-ip-country-region': 'VIC', 'x-vercel-ip-city': 'Melbourne', 'x-forwarded-for': '203.0.113.7' }
const LAGOS = { 'x-vercel-ip-country': 'NG', 'x-vercel-ip-country-region': 'LA', 'x-vercel-ip-city': 'Lagos', 'x-forwarded-for': '198.51.100.9' }

describe('parseDevice / deviceKey', () => {
  it('identifies browser, OS and kind', () => {
    expect(parseDevice(CHROME_WIN)).toEqual({ kind: 'desktop', os: 'Windows', browser: 'Chrome' })
    expect(parseDevice(SAFARI_IPHONE)).toEqual({ kind: 'phone', os: 'iOS', browser: 'Safari' })
    expect(parseDevice(EDGE_WIN).browser).toBe('Edge')
  })
  it('a browser version bump is NOT a new device', () => {
    expect(deviceKey(parseDevice(CHROME_WIN_NEWER))).toBe(deviceKey(parseDevice(CHROME_WIN)))
  })
  it('missing UA is unknown, not a guess', () => {
    expect(parseDevice(null).kind).toBe('unknown')
  })
})

describe('geo + ip', () => {
  it('reads Vercel headers and decodes RFC3986 city', () => {
    const g = readGeo(hdrs({ 'x-vercel-ip-country': 'AU', 'x-vercel-ip-country-region': 'NSW', 'x-vercel-ip-city': 'S%C3%A3o%20Paulo' }))
    expect(g.city).toBe('São Paulo')
    expect(locationKey(g)).toBe('AU|NSW')
  })
  it('no country → unknown location (null key)', () => {
    expect(locationKey(readGeo(hdrs({})))).toBeNull()
  })
  it('masks IPs', () => {
    expect(maskIp('203.0.113.7')).toBe('203.0.113.x')
    expect(maskIp('2001:db8:85a3::1')).toBe('2001:db8:…')
    expect(maskIp(null)).toBeNull()
  })
})

describe('classifySighting', () => {
  const home = { device_key: 'desktop|Windows|Chrome', location_key: 'AU|VIC' }
  it('first ever sighting is a baseline, never an alert', () => {
    expect(classifySighting(home, [])).toBe('baseline')
  })
  it('known device + region', () => {
    expect(classifySighting(home, [home])).toBe('known')
  })
  it('new device', () => {
    expect(classifySighting({ ...home, device_key: 'phone|Android|Chrome' }, [home])).toBe('new_device')
  })
  it('new region', () => {
    expect(classifySighting({ ...home, location_key: 'NG|LA' }, [home])).toBe('new_location')
  })
  it('both', () => {
    expect(classifySighting({ device_key: 'phone|Android|Chrome', location_key: 'NG|LA' }, [home])).toBe('new_device_and_location')
  })
  it('unknown current location never counts as new', () => {
    expect(classifySighting({ ...home, location_key: null }, [home])).toBe('known')
  })
})

function makeDeps(history: Array<{ device_key: string; location_key: string | null; created_at: string }>, opts: { historyError?: string; recordError?: string } = {}) {
  const recordSighting = vi.fn(async () => ({ error: opts.recordError ?? null }))
  const createAlert = vi.fn(async () => 'dec-1')
  const deps: SightingDeps = {
    loadHistory: vi.fn(async () => ({ rows: history, error: opts.historyError ?? null })),
    recordSighting, createAlert,
  }
  return { deps, recordSighting, createAlert }
}

const NOW = new Date('2026-12-19T03:00:00Z')
const longAgo = '2026-12-01T00:00:00Z'

describe('processSighting', () => {
  it('baseline: records, does not alert', async () => {
    const { deps, recordSighting, createAlert } = makeDeps([])
    const r = await processSighting({ userId: 'u', userAgent: CHROME_WIN, headers: hdrs(MEL), now: NOW }, deps)
    expect(r.verdict).toBe('baseline')
    expect(recordSighting).toHaveBeenCalledTimes(1)
    expect(createAlert).not.toHaveBeenCalled()
  })

  it('attacker on a new phone in a new country → one Was-this-you card with masked IP + /profile link', async () => {
    const { deps, createAlert } = makeDeps([{ device_key: 'desktop|Windows|Chrome', location_key: 'AU|VIC', created_at: longAgo }])
    const r = await processSighting({ userId: 'u', userAgent: SAFARI_IPHONE, headers: hdrs(LAGOS), now: NOW, timezone: 'Australia/Melbourne' }, deps)
    expect(r.verdict).toBe('new_device_and_location')
    expect(r.alert_id).toBe('dec-1')
    const [copy, payload] = createAlert.mock.calls[0] as unknown as [{ title: string; subtitle: string }, Record<string, unknown>]
    expect(copy.title).toMatch(/was this you\?/i)
    expect(copy.subtitle).toContain('Lagos')
    expect(copy.subtitle).toContain('198.51.100.x')
    expect(copy.subtitle).not.toContain('198.51.100.9')
    expect(copy.subtitle).toMatch(/Nothing has been locked/)
    expect(payload.account_security_url).toBe('/profile')
    expect(payload.watch_only).toBe(true)
  })

  it('same device+region seen within 24h: no new row, no alert', async () => {
    const { deps, recordSighting, createAlert } = makeDeps([{ device_key: 'desktop|Windows|Chrome', location_key: 'AU|VIC', created_at: '2026-12-19T01:00:00Z' }])
    await processSighting({ userId: 'u', userAgent: CHROME_WIN, headers: hdrs(MEL), now: NOW }, deps)
    expect(recordSighting).not.toHaveBeenCalled()
    expect(createAlert).not.toHaveBeenCalled()
  })

  it('history unreadable → no record, no alert (never makes an attacker device look known)', async () => {
    const { deps, recordSighting, createAlert } = makeDeps([], { historyError: 'boom' })
    const r = await processSighting({ userId: 'u', userAgent: SAFARI_IPHONE, headers: hdrs(LAGOS), now: NOW }, deps)
    expect(r.verdict).toBe('history_unavailable')
    expect(recordSighting).not.toHaveBeenCalled()
    expect(createAlert).not.toHaveBeenCalled()
  })

  it('sighting row failed to save → no alert (would re-alert every load)', async () => {
    const { deps, createAlert } = makeDeps([{ device_key: 'desktop|Windows|Chrome', location_key: 'AU|VIC', created_at: longAgo }], { recordError: 'rls' })
    const r = await processSighting({ userId: 'u', userAgent: SAFARI_IPHONE, headers: hdrs(LAGOS), now: NOW }, deps)
    expect(r.recorded).toBe(false)
    expect(createAlert).not.toHaveBeenCalled()
  })
})

describe('buildAlertCopy', () => {
  it('unknown location reads as unknown, not invented', () => {
    const c = buildAlertCopy('new_device', parseDevice(SAFARI_IPHONE), { country: null, region: null, city: null }, null, NOW, null)
    expect(c.subtitle).toContain('an unknown location')
    expect(c.subtitle).not.toContain('IP ')
  })
})
