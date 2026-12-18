// SCAM-3 (19 Dec 2026) — new-device / new-location sign-in alert to the OWNER. WATCH-AND-WARN ONLY.
//
// WHAT THIS IS: when the owner's account is used from a device (browser + OS + phone/desktop) or a
// region it has not been seen from in the last 90 days, the owner gets ONE "Was this you?" decision
// card (and the existing owner push, via createDecision → notifyOwner). The card links to Account
// security (/profile: change password, which signs out every other session; sign out everywhere).
//
// WHAT THIS IS NOT: no lock, no forced sign-out, no auth-flow change, no message to anyone but the
// owner. Approving the card only records "yes, it was me" (the decisions route only flips status).
//
// SOURCE OF TRUTH — measured, not assumed (19 Dec 2026):
//   • auth.sessions holds ip + user_agent, but the auth schema is not reachable through PostgREST and
//     there is no public RPC over it (pg_proc searched). Reading it needs DDL → PARKED (see run log).
//   • audit_logs (business_id, user_id, action, resource_type, resource_id uuid, ip_address,
//     user_agent, metadata jsonb) has NO action CHECK and owner-only RLS. It is the store.
//   • Location comes from Vercel's own request headers (x-vercel-ip-country / -country-region /
//     -city; city is RFC3986-encoded) — read from vercel.com/docs/headers/request-headers, 19 Dec 2026.
//     No third-party geo-IP call. Missing headers (local dev, non-Vercel) → location UNKNOWN, and an
//     unknown location never counts as "new" (GROUNDING-TEETH: unknown is not a finding).
//
// FALSE-ALARM DISCIPLINE: the device key carries NO version numbers (a Chrome auto-update is not a
// new device), and location is country+region only (mobile IPs hop suburbs and cities constantly).
// The very first sighting for an account is a BASELINE, never an alert — there is nothing to compare.

export interface DeviceInfo {
  kind: 'phone' | 'tablet' | 'desktop' | 'unknown'
  os: string
  browser: string
}

export interface GeoInfo {
  country: string | null
  region: string | null
  city: string | null
}

export interface Sighting {
  device_key: string
  location_key: string | null
}

export type SightingVerdict =
  | 'baseline'           // first sighting on record — nothing to compare against, no alert
  | 'known'              // device and (known) location both seen before
  | 'new_device'
  | 'new_location'
  | 'new_device_and_location'

/** The decision `kind` of the "Was this you?" card (aria_autopilot_actions.kind). AUTH-HARDEN-1 moved
 * it here from the session-seen route so the "Not me" route reads the same constant (no drift). */
export const SIGN_IN_ALERT_KIND = 'security_new_sign_in'

/** How far back a device/location still counts as "seen before". */
export const SEEN_WINDOW_DAYS = 90
/** One sighting row per device+location per this window — keeps the log readable, not a flood. */
export const RECORD_DEDUPE_HOURS = 24

export function parseDevice(userAgent: string | null | undefined): DeviceInfo {
  const ua = String(userAgent ?? '')
  if (!ua) return { kind: 'unknown', os: 'Unknown OS', browser: 'Unknown browser' }

  let os = 'Unknown OS'
  if (/iPhone|iPod/i.test(ua)) os = 'iOS'
  else if (/iPad/i.test(ua)) os = 'iPadOS'
  else if (/Android/i.test(ua)) os = 'Android'
  else if (/CrOS/i.test(ua)) os = 'ChromeOS'
  else if (/Windows/i.test(ua)) os = 'Windows'
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS'
  else if (/Linux/i.test(ua)) os = 'Linux'

  // Order matters: Edge and Opera carry "Chrome", Chrome carries "Safari".
  let browser = 'Unknown browser'
  if (/Edg(e|A|iOS)?\//i.test(ua)) browser = 'Edge'
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera'
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet'
  else if (/Firefox|FxiOS/i.test(ua)) browser = 'Firefox'
  else if (/Chrome|CriOS/i.test(ua)) browser = 'Chrome'
  else if (/Safari/i.test(ua)) browser = 'Safari'

  let kind: DeviceInfo['kind'] = 'desktop'
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) kind = 'tablet'
  else if (/Mobi|iPhone|iPod|Android/i.test(ua)) kind = 'phone'
  if (os === 'Unknown OS' && browser === 'Unknown browser') kind = 'unknown'

  return { kind, os, browser }
}

export function deviceKey(d: DeviceInfo): string {
  return `${d.kind}|${d.os}|${d.browser}`
}

export function describeDevice(d: DeviceInfo): string {
  const kind = d.kind === 'unknown' ? '' : ` (${d.kind})`
  return `${d.browser} on ${d.os}${kind}`
}

function headerValue(h: Headers, name: string): string | null {
  const v = h.get(name)
  if (!v) return null
  try { return decodeURIComponent(v).trim() || null } catch { return v.trim() || null }
}

export function readGeo(h: Headers): GeoInfo {
  return {
    country: headerValue(h, 'x-vercel-ip-country'),
    region: headerValue(h, 'x-vercel-ip-country-region'),
    city: headerValue(h, 'x-vercel-ip-city'),
  }
}

/** Country+region, or null when the country is unknown. City is display-only. */
export function locationKey(g: GeoInfo): string | null {
  if (!g.country) return null
  return `${g.country}|${g.region ?? ''}`
}

export function describeLocation(g: GeoInfo): string {
  const parts = [g.city, g.region, g.country].filter(Boolean)
  return parts.length ? parts.join(', ') : 'an unknown location'
}

/** First IP from x-forwarded-for (Vercel overwrites it — not client-spoofable there). */
export function readIp(h: Headers): string | null {
  const xff = h.get('x-forwarded-for')
  if (xff) return xff.split(',')[0].trim() || null
  return h.get('x-real-ip')
}

/** Show enough to recognise, not enough to copy: 203.0.113.x / 2001:db8:…  */
export function maskIp(ip: string | null): string | null {
  if (!ip) return null
  if (ip.includes('.')) {
    const p = ip.split('.')
    return p.length === 4 ? `${p[0]}.${p[1]}.${p[2]}.x` : null
  }
  const p = ip.split(':').filter(Boolean)
  return p.length >= 2 ? `${p[0]}:${p[1]}:…` : null
}

/**
 * The verdict. `history` = this account's prior sightings inside SEEN_WINDOW_DAYS.
 * An unknown current location is never "new"; a known one is new only if no prior sighting had it.
 */
export function classifySighting(current: Sighting, history: Sighting[]): SightingVerdict {
  if (history.length === 0) return 'baseline'
  const deviceSeen = history.some(h => h.device_key === current.device_key)
  const locationSeen = current.location_key === null
    || history.some(h => h.location_key === current.location_key)
  if (!deviceSeen && !locationSeen) return 'new_device_and_location'
  if (!deviceSeen) return 'new_device'
  if (!locationSeen) return 'new_location'
  return 'known'
}

export function shouldAlert(v: SightingVerdict): boolean {
  return v === 'new_device' || v === 'new_location' || v === 'new_device_and_location'
}

export interface AlertCopy {
  title: string
  subtitle: string
  reason: string
}

/** The card. Facts only — device, place, time. The ask is the owner's call, never ours. */
export function buildAlertCopy(
  v: SightingVerdict, device: DeviceInfo, geo: GeoInfo, ipMasked: string | null, at: Date, timezone: string | null,
): AlertCopy {
  const what = v === 'new_device' ? 'a new device'
    : v === 'new_location' ? 'a new location'
    : 'a new device in a new location'
  let when: string
  try {
    when = new Intl.DateTimeFormat('en-AU', {
      timeZone: timezone || 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short',
      hour: 'numeric', minute: '2-digit',
    }).format(at)
  } catch {
    when = at.toISOString()
  }
  const ipPart = ipMasked ? ` · IP ${ipMasked}` : ''
  return {
    title: `New sign-in to your Aria account from ${what} — was this you?`,
    subtitle: `${describeDevice(device)} · ${describeLocation(geo)}${ipPart} · ${when}. `
      + `If this wasn't you, open Account security now: change your password (this signs out every other device), `
      + `or use Sign out all devices. Nothing has been locked or changed.`,
    reason: `Your account has not been seen from this ${v === 'new_location' ? 'region' : 'device'} in the last ${SEEN_WINDOW_DAYS} days.`,
  }
}

// ── Orchestration (deps injected so it is testable without a database) ─────────────────────────

export interface SightingDeps {
  /** Prior sightings for this user within SEEN_WINDOW_DAYS, newest first, with their timestamps. */
  loadHistory(userId: string, sinceIso: string): Promise<{ rows: Array<Sighting & { created_at: string }>; error: string | null }>
  recordSighting(row: { device: DeviceInfo; geo: GeoInfo; device_key: string; location_key: string | null; verdict: SightingVerdict }): Promise<{ error: string | null }>
  createAlert(copy: AlertCopy, payload: Record<string, unknown>): Promise<string | null>
}

export interface SightingResult {
  verdict: SightingVerdict | 'history_unavailable'
  recorded: boolean
  alert_id: string | null
}

export async function processSighting(
  input: { userId: string; userAgent: string | null; headers: Headers; now?: Date; timezone?: string | null },
  deps: SightingDeps,
): Promise<SightingResult> {
  const now = input.now ?? new Date()
  const device = parseDevice(input.userAgent)
  const geo = readGeo(input.headers)
  const current: Sighting = { device_key: deviceKey(device), location_key: locationKey(geo) }

  const since = new Date(now.getTime() - SEEN_WINDOW_DAYS * 86_400_000).toISOString()
  const { rows, error } = await deps.loadHistory(input.userId, since)
  // If we cannot read the history we cannot honestly say "new" — and must not record a sighting
  // that would later make an attacker's device look "known". Do nothing, say so.
  if (error) return { verdict: 'history_unavailable', recorded: false, alert_id: null }

  const verdict = classifySighting(current, rows)

  const dedupeCutoff = now.getTime() - RECORD_DEDUPE_HOURS * 3_600_000
  const recentSame = rows.some(r =>
    r.device_key === current.device_key && r.location_key === current.location_key
    && new Date(r.created_at).getTime() >= dedupeCutoff)

  let recorded = false
  if (!recentSame) {
    const rec = await deps.recordSighting({ device, geo, ...current, verdict })
    recorded = !rec.error
  }

  let alert_id: string | null = null
  // Alert only when the sighting row landed: otherwise the next page load would alert again.
  if (shouldAlert(verdict) && recorded) {
    const ip = readIp(input.headers)
    const copy = buildAlertCopy(verdict, device, geo, maskIp(ip), now, input.timezone ?? null)
    alert_id = await deps.createAlert(copy, {
      verdict,
      device: describeDevice(device),
      location: describeLocation(geo),
      ip_masked: maskIp(ip),
      seen_at: now.toISOString(),
      account_security_url: '/profile',
      watch_only: true,
    })
  }
  return { verdict, recorded, alert_id }
}
