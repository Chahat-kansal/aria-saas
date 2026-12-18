// SCAM-5 (19 Dec 2026) — export alarm. WATCH-AND-WARN ONLY.
//
// Every customer/staff data export is written to the owner's activity log (audit_logs,
// action 'data.exported'). An export that is LARGE, or happens OUTSIDE TRADING HOURS, also raises
// ONE urgent owner card (createDecision → the existing owner push). Nothing is blocked, throttled
// or delayed — the export itself is never touched by this code beyond being recorded AFTER it is built.
//
// WHY: a stolen owner/manager login is most valuable as a customer list (phishing, SIM-swap, resale)
// or a staff list (payroll redirection scams). Bulk export is the moment that data leaves.
//
// THRESHOLDS — documented defaults, not measured figures (there is no per-business baseline yet):
//   customers ≥ 200 rows, staff ≥ 20 rows. Trading hours come from business_hours (live table,
//   day_of_week 0 = Sunday, matching query_calendar in aria-tools.ts), with a 60-minute grace either
//   side for opening/closing admin. Unknown hours → "outside hours" is NEVER claimed (GROUNDING-TEETH).

import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { createDecision } from '@/lib/decisions/createDecision'

export type ExportKind = 'customers' | 'staff'

export const LARGE_EXPORT_ROWS: Record<ExportKind, number> = { customers: 200, staff: 20 }
export const HOURS_GRACE_MINUTES = 60
export const EXPORT_ALERT_KIND = 'security_data_export'

export interface HoursRow {
  day_of_week: number
  open_time: string | null
  close_time: string | null
  is_closed: boolean | null
}

export type ExportFlag = 'large' | 'outside_trading_hours' | 'after_new_device_sign_in'

// SCAM-QW4 (19 Dec 2026) — the export ⨝ new-device join. A stolen login's two moves are "sign in
// from the attacker's device" then "take the customer list". SCAM-3 records the first (audit_logs
// 'auth.session_seen' with a new_* verdict, same user); this window says how recent it must be for
// an export to count as following it. A documented default, not a measured figure.
export const NEW_DEVICE_JOIN_HOURS = 24

export interface RecentNewDeviceSignIn {
  at: string
  verdict: 'new_device' | 'new_location' | 'new_device_and_location'
  device: string | null
  location: string | null
}

export type ExportSeverity = 'none' | 'high' | 'critical'

/**
 * high = one reason to look; critical = the export is itself unusual (large / outside hours) AND it
 * follows a new-device sign-in by the same account — the takeover shape. Watch-only either way.
 */
export function exportSeverity(flags: ExportFlag[]): ExportSeverity {
  if (flags.length === 0) return 'none'
  const joined = flags.includes('after_new_device_sign_in')
  const unusual = flags.includes('large') || flags.includes('outside_trading_hours')
  return joined && unusual ? 'critical' : 'high'
}

/** The newest new-device/new-region sighting for this user inside the window ending at `at`, or null. */
export function findRecentNewDeviceSignIn(
  rows: Array<{ created_at: string; metadata: Record<string, unknown> | null }>, at: Date,
): RecentNewDeviceSignIn | null {
  const from = at.getTime() - NEW_DEVICE_JOIN_HOURS * 3_600_000
  let best: RecentNewDeviceSignIn | null = null
  for (const r of rows) {
    const t = new Date(r.created_at).getTime()
    if (!Number.isFinite(t) || t < from || t > at.getTime()) continue
    const m = r.metadata ?? {}
    const v = m.verdict
    if (v !== 'new_device' && v !== 'new_location' && v !== 'new_device_and_location') continue
    if (best && new Date(best.at).getTime() >= t) continue
    const dev = (m.device ?? null) as { browser?: string; os?: string } | null
    const geo = (m.geo ?? null) as { city?: string | null; region?: string | null; country?: string | null } | null
    const place = geo ? [geo.city, geo.region, geo.country].filter(Boolean).join(', ') : ''
    best = {
      at: r.created_at, verdict: v,
      device: dev && dev.browser && dev.os ? `${dev.browser} on ${dev.os}` : null,
      location: place || null,
    }
  }
  return best
}

function toMinutes(t: string | null): number | null {
  if (!t) return null
  const m = /^(\d{1,2}):(\d{2})/.exec(t)
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2])
}

/** Local day-of-week (0 = Sunday) and minute-of-day in the business's timezone. */
export function localClock(at: Date, timezone: string | null): { dow: number; minutes: number } {
  const tz = timezone || 'Australia/Melbourne'
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = new Intl.DateTimeFormat('en-AU', { timeZone: tz, weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(at)
  } catch {
    parts = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Melbourne', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(at)
  }
  const wd = parts.find(p => p.type === 'weekday')?.value ?? 'Sun'
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(wd.slice(0, 3))
  const hour = Number(parts.find(p => p.type === 'hour')?.value ?? 0) % 24
  const minute = Number(parts.find(p => p.type === 'minute')?.value ?? 0)
  return { dow: dow < 0 ? 0 : dow, minutes: hour * 60 + minute }
}

/**
 * true = outside trading hours, false = inside, null = UNKNOWN (no hours row for that day, or
 * unparseable times). Unknown is never reported as outside.
 */
export function isOutsideTradingHours(at: Date, timezone: string | null, hours: HoursRow[]): boolean | null {
  const { dow, minutes } = localClock(at, timezone)
  const row = hours.find(h => Number(h.day_of_week) === dow)
  if (!row) return null
  if (row.is_closed) return true
  const open = toMinutes(row.open_time)
  const close = toMinutes(row.close_time)
  if (open === null || close === null) return null
  const g = HOURS_GRACE_MINUTES
  if (close > open) return minutes < open - g || minutes > close + g
  // Overnight trading (close past midnight): inside if after open OR before close.
  const inside = minutes >= open - g || minutes <= close + g
  return !inside
}

export function evaluateExport(
  input: { kind: ExportKind; rowCount: number; at: Date; timezone: string | null; hours: HoursRow[]; recentNewDevice?: RecentNewDeviceSignIn | null },
): { flags: ExportFlag[]; outside: boolean | null } {
  const flags: ExportFlag[] = []
  if (input.rowCount >= LARGE_EXPORT_ROWS[input.kind]) flags.push('large')
  const outside = isOutsideTradingHours(input.at, input.timezone, input.hours)
  if (outside === true) flags.push('outside_trading_hours')
  // SCAM-QW4 — an export of any size soon after a new-device sign-in by the same account.
  if (input.rowCount > 0 && input.recentNewDevice) flags.push('after_new_device_sign_in')
  return { flags, outside }
}

export function buildExportAlertCopy(
  input: { kind: ExportKind; rowCount: number; flags: ExportFlag[]; actor: string; at: Date; timezone: string | null; source: string; recentNewDevice?: RecentNewDeviceSignIn | null },
): { title: string; subtitle: string; reason: string } {
  const noun = input.kind === 'customers' ? 'customer' : 'staff'
  const n = input.rowCount.toLocaleString('en-AU')
  const when = (() => {
    try {
      return new Intl.DateTimeFormat('en-AU', { timeZone: input.timezone || 'Australia/Melbourne', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(input.at)
    } catch { return input.at.toISOString() }
  })()
  const why: string[] = []
  if (input.flags.includes('large')) why.push(`${n} ${noun} records is a large export (alert from ${LARGE_EXPORT_ROWS[input.kind]})`)
  if (input.flags.includes('outside_trading_hours')) why.push('it happened outside your trading hours')
  const nd = input.flags.includes('after_new_device_sign_in') ? (input.recentNewDevice ?? null) : null
  if (input.flags.includes('after_new_device_sign_in')) {
    const what = nd?.verdict === 'new_location' ? 'a new region' : 'a new device'
    const detail = [nd?.device, nd?.location].filter(Boolean).join(', ')
    why.push(`the same account signed in from ${what}${detail ? ` (${detail})` : ''} in the ${NEW_DEVICE_JOIN_HOURS} hours before it`)
  }
  const critical = exportSeverity(input.flags) === 'critical'
  return {
    title: `${critical ? 'Possible account takeover: ' : ''}${n} ${noun} records were exported${input.flags.includes('outside_trading_hours') ? ' outside trading hours' : ''}${nd ? ' soon after a new-device sign-in' : ''} — was this you?`,
    subtitle: `${input.actor} · ${input.source} · ${when}. If you don't recognise this, open Account security `
      + `(change your password, Sign out all devices) and check who has access. Nothing was blocked.`,
    reason: `Flagged because ${why.join(' and ')}.`,
  }
}

// ── Recording (server) ──────────────────────────────────────────────────────────────────────────

export interface RecordExportParams {
  businessId: string
  userId: string
  /** Owner-readable who: the account email, or "Your account". */
  actor: string
  kind: ExportKind
  rowCount: number
  /** Where it came from, owner-readable, e.g. 'Full business export', 'Payroll CSV'. */
  source: string
  request?: Request
  /** True when the row count was reported by the browser rather than counted by the server. */
  clientReported?: boolean
  now?: Date
}

export interface RecordExportResult {
  logged: boolean
  flags: ExportFlag[]
  alert_id: string | null
}

/**
 * Call AFTER the export payload is built, BEFORE returning it. Never throws; never blocks.
 * A failed audit write is logged and reported, and the export still goes out.
 */
export async function recordDataExport(p: RecordExportParams): Promise<RecordExportResult> {
  try {
    const at = p.now ?? new Date()
    const [bizRes, hoursRes, signInRes] = await Promise.all([
      supabaseAdmin.from('businesses').select('timezone').eq('id', p.businessId).maybeSingle(),
      supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', p.businessId),
      // SCAM-QW4 — this account's SCAM-3 sightings in the join window (new_* verdicts filtered in code).
      supabaseAdmin.from('audit_logs').select('created_at, metadata')
        .eq('user_id', p.userId).eq('action', 'auth.session_seen')
        .gte('created_at', new Date(at.getTime() - NEW_DEVICE_JOIN_HOURS * 3_600_000).toISOString())
        .order('created_at', { ascending: false }).limit(200),
    ])
    // A failed sightings read → the join is UNKNOWN and simply not claimed; the export alarm's
    // other two flags still run.
    if (signInRes.error) console.error('[export-watch] sign-in sightings read failed', signInRes.error.message)
    const recentNewDevice = signInRes.error ? null
      : findRecentNewDeviceSignIn((signInRes.data ?? []) as Array<{ created_at: string; metadata: Record<string, unknown> | null }>, at)
    if (bizRes.error) console.error('[export-watch] business read failed', bizRes.error.message)
    if (hoursRes.error) console.error('[export-watch] business_hours read failed', hoursRes.error.message)
    const timezone = (bizRes.data?.timezone as string) ?? null
    // A failed hours read leaves hours empty → outside-hours is UNKNOWN, never claimed.
    const hours = (hoursRes.error ? [] : (hoursRes.data ?? [])) as HoursRow[]

    const { flags, outside } = evaluateExport({ kind: p.kind, rowCount: p.rowCount, at, timezone, hours, recentNewDevice })
    const severity = exportSeverity(flags)

    const logged = await logAuditEvent(supabaseAdmin, {
      businessId: p.businessId, userId: p.userId, action: 'data.exported', resourceType: p.kind,
      request: p.request,
      metadata: {
        export_kind: p.kind, row_count: p.rowCount, source: p.source, actor: p.actor,
        flags, outside_trading_hours: outside, client_reported: !!p.clientReported,
        severity, new_device_sign_in_at: recentNewDevice?.at ?? null,
      },
    })

    let alert_id: string | null = null
    if (flags.length > 0) {
      const copy = buildExportAlertCopy({ kind: p.kind, rowCount: p.rowCount, flags, actor: p.actor, at, timezone, source: p.source, recentNewDevice })
      alert_id = await createDecision({
        business_id: p.businessId,
        domain: 'compliance',
        kind: EXPORT_ALERT_KIND,
        title: copy.title,
        subtitle: copy.subtitle,
        aria_reason: copy.reason,
        priority: 'urgent',
        requires_stepup: true,
        category: 'security',
        agent_type: 'export_watch',
        payload: {
          export_kind: p.kind, row_count: p.rowCount, flags, severity, actor: p.actor, source: p.source,
          new_device_sign_in: recentNewDevice,
          exported_at: at.toISOString(), account_security_url: '/profile',
          activity_log_url: '/dashboard/settings/audit-log', watch_only: true,
        },
        emit: false,
        notify: true,
      })
      if (alert_id) {
        await logAuditEvent(supabaseAdmin, {
          businessId: p.businessId, userId: p.userId, action: 'security.export_alert', resourceType: 'decision',
          resourceId: alert_id, request: p.request, metadata: { export_kind: p.kind, row_count: p.rowCount, flags, severity },
        })
      }
    }
    return { logged: !logged.error, flags, alert_id }
  } catch (err) {
    console.error('[export-watch] failed', err instanceof Error ? err.message : err)
    return { logged: false, flags: [], alert_id: null }
  }
}
