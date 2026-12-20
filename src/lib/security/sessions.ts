// AUTH-HARDEN-1 P4 — the owner's devices/sessions, shaped for the devices page. Pure + injected I/O.
//
// TWO SOURCES, NEVER BLURRED:
//   • 'sessions'  — live Supabase sessions via public.aria_list_user_sessions (PARKED DDL:
//                   docs/aria/DDL-AUTH-HARDEN-1.sql). These are real, revocable sign-ins.
//   • 'sightings' — until that DDL is applied: the devices SCAM-3 has SEEN this account use
//                   (audit_logs 'auth.session_seen'). Shown labelled as "seen", never as "signed in
//                   now", and with no per-row sign-out (there is no session id to revoke).
import { describeDevice, maskIp, parseDevice, type Sighting } from '@/lib/security/sign-in-watch'

export interface SessionRow {
  id: string
  created_at: string | null
  updated_at: string | null
  refreshed_at: string | null
  not_after: string | null
  aal: string | null
  user_agent: string | null
  ip: string | null
}

export interface DeviceView {
  session_id: string | null
  device: string
  ip_masked: string | null
  location: string | null
  first_seen: string | null
  last_active: string | null
  current: boolean
  strong: boolean
}

/** PostgREST says "no such function" (DDL not applied yet) — distinct from a real failure. */
export function isRpcMissing(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false
  return err.code === 'PGRST202' || err.code === '42883' || /could not find the function/i.test(String(err.message ?? ''))
}

/** auth.sessions.refreshed_at is `timestamp WITHOUT time zone` (UTC by Supabase convention). */
function utcIso(v: string | null): string | null {
  if (!v) return null
  const t = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : v + 'Z')
  return Number.isNaN(t.getTime()) ? null : t.toISOString()
}

export function sessionsToView(rows: SessionRow[], currentSessionId: string | null): DeviceView[] {
  return rows.map(r => ({
    session_id: r.id,
    device: describeDevice(parseDevice(r.user_agent)),
    ip_masked: maskIp(r.ip),
    location: null, // auth.sessions has an IP but no place; we do not geo-locate IPs (no third party)
    first_seen: r.created_at,
    last_active: utcIso(r.refreshed_at) ?? r.updated_at ?? r.created_at,
    current: !!currentSessionId && r.id === currentSessionId,
    strong: r.aal === 'aal2',
  }))
}

export interface SightingRow { created_at: string; metadata: Record<string, unknown> | null; ip_address: string | null }

/**
 * Fallback: one row per device+location the account was seen from, newest first.
 * FIX-ROUND-5 P6 (phone audit 4, U8) — sightings are recorded at most once per 24 h per device+place
 * (RECORD_DEDUPE_HOURS), so the device making THIS request showed "last seen" up to a day ago and was
 * not marked. When the caller passes the current request's device+location keys (same derivation as
 * the beacon: deviceKey(parseDevice(UA)) + locationKey(readGeo(headers))), that row is this device,
 * seen now.
 */
export function sightingsToView(rows: SightingRow[], current?: Sighting | null, now: Date = new Date()): DeviceView[] {
  const seen = new Map<string, DeviceView>()
  for (const r of rows) {
    const m = r.metadata ?? {}
    const key = `${String(m.device_key ?? '')}|${String(m.location_key ?? '')}`
    if (!m.device_key) continue
    const existing = seen.get(key)
    if (existing) {
      if (!existing.first_seen || r.created_at < existing.first_seen) existing.first_seen = r.created_at
      continue
    }
    seen.set(key, {
      session_id: null,
      device: typeof m.device === 'object' && m.device ? describeDevice(m.device as Parameters<typeof describeDevice>[0]) : 'Unknown device',
      ip_masked: maskIp(r.ip_address),
      location: typeof m.geo === 'object' && m.geo
        ? [(m.geo as { region?: string | null }).region, (m.geo as { country?: string | null }).country].filter(Boolean).join(', ') || null
        : null,
      first_seen: r.created_at,
      last_active: r.created_at,
      current: false,
      strong: false,
    })
  }
  const out = [...seen.values()]
  if (current?.device_key) {
    const k = `${current.device_key}|${current.location_key ?? ''}`
    for (const [key, v] of seen) if (key === k) { v.current = true; v.last_active = now.toISOString() }
  }
  return out
}
