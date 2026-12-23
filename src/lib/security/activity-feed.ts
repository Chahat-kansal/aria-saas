// SCAM-4 (19 Dec 2026) — the owner's READABLE activity log: who viewed / changed / exported what,
// from where, when. A formatter over the EXISTING stores — no new table, no copy:
//   • audit_logs   — account-level events: sign-ins seen, exports, business switches, visa file access,
//                    security alerts (written via logAuditEvent).
//   • activity_log — operational events: register open/close, sales, owner decisions, bookings.
// Both are read server-side, scoped to ONE business the caller owns (see /api/security/activity).
//
// Wording rule: say only what the row says. Unknown actor → "Someone (account not on your team list)",
// never a guessed name; unknown place → nothing, never invented.

import { describeDevice, maskIp, parseDevice } from './sign-in-watch'

export type ActivityCategory = 'sign_in' | 'export' | 'view' | 'change' | 'security_alert' | 'operations'

export interface AuditRow {
  id: string
  user_id: string | null
  action: string
  resource_type: string | null
  resource_id: string | null
  ip_address: string | null
  user_agent: string | null
  metadata: Record<string, unknown> | null
  created_at: string
}

export interface ActivityLogRow {
  id: string
  action_type: string
  description: string | null
  metadata: Record<string, unknown> | null
  created_at: string
}

export interface FeedItem {
  id: string
  at: string
  category: ActivityCategory
  who: string
  what: string
  where: string | null
  flagged: boolean
  source: 'audit_logs' | 'activity_log'
}

const AUDIT_CATEGORY: Record<string, ActivityCategory> = {
  'auth.session_seen': 'sign_in',
  'auth.login': 'sign_in',
  'auth.logout': 'sign_in',
  'data.exported': 'export',
  'visa_document.downloaded': 'export',
  'visa_client.viewed': 'view',
  'security.new_sign_in_alert': 'security_alert',
  'security.export_alert': 'security_alert',
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

function num(v: unknown): number | null {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export function resolveWho(userId: string | null, ownerId: string, team: Map<string, string>): string {
  if (!userId) return 'Aria / system'
  if (userId === ownerId) return 'You'
  const name = team.get(userId)
  return name ? name : 'Someone (account not on your team list)'
}

function whereFrom(row: AuditRow): string | null {
  const m = row.metadata ?? {}
  const geo = (m.geo ?? {}) as Record<string, unknown>
  const place = [str(geo.city), str(geo.region), str(geo.country)].filter(Boolean).join(', ')
  const device = row.user_agent ? describeDevice(parseDevice(row.user_agent)) : null
  const ip = maskIp(row.ip_address)
  const parts = [device, place || null, ip ? `IP ${ip}` : null].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

export function describeAudit(row: AuditRow, ownerId: string, team: Map<string, string>): FeedItem {
  const m = row.metadata ?? {}
  const who = resolveWho(row.user_id, ownerId, team)
  let what: string
  let flagged = false
  switch (row.action) {
    case 'auth.session_seen': {
      const v = str(m.verdict)
      what = v === 'new_device' ? 'Signed in from a new device'
        : v === 'new_location' ? 'Signed in from a new region'
        : v === 'new_device_and_location' ? 'Signed in from a new device in a new region'
        : v === 'baseline' ? 'Signed in (first device on record)'
        : 'Signed in'
      flagged = v === 'new_device' || v === 'new_location' || v === 'new_device_and_location'
      break
    }
    case 'data.exported': {
      const rawKind = str(m.export_kind) ?? str(row.resource_type) ?? 'data'
      const kind = rawKind === 'customers' ? 'customer' : rawKind
      const n = num(m.row_count)
      const source = str(m.source)
      what = `Exported ${n !== null ? n.toLocaleString('en-AU') + ' ' : ''}${kind} record${n === 1 ? '' : 's'}${source ? ` — ${source}` : ''}`
      const flags = Array.isArray(m.flags) ? (m.flags as unknown[]).map(String) : []
      if (flags.includes('outside_trading_hours')) what += ' (outside trading hours)'
      if (flags.includes('after_new_device_sign_in')) what += ' (soon after a new-device sign-in)'
      if (m.client_reported === true) what += ' · reported by the browser'
      flagged = flags.length > 0
      break
    }
    case 'security.new_sign_in_alert':
      what = 'Aria raised a "Was this you?" sign-in alert'
      flagged = true
      break
    case 'security.export_alert':
      what = 'Aria raised an export alert'
      flagged = true
      break
    case 'security.scam_check': {
      // SCAM-QW1 — metadata only; the checked content was never stored.
      const v = str(m.verdict)
      what = 'Ran a "Pause before you pay" check'
        + (v === 'likely_scam' ? ' — looked like a scam' : v === 'suspicious' ? ' — had warning signs' : v === 'no_red_flags_found' ? ' — no common scam signs' : '')
      break
    }
    case 'security.scam_incident_step':
      // SCAM-QW3 — the owner's own "I've been scammed" record (step id + optional reference only).
      what = 'Recorded a scam-response step: ' + (str(m.step_id) ?? 'step').replace(/_/g, ' ')
        + (str(m.reference) ? ' (ref ' + str(m.reference) + ')' : '')
      flagged = true
      break
    case 'business.switched': what = 'Switched the active business'; break
    case 'auth.login': what = 'Signed in'; break
    case 'auth.logout': what = 'Signed out'; break
    case 'visa_client.viewed': what = 'Viewed a client file'; break
    case 'visa_client.created': what = 'Created a client file'; break
    case 'visa_client.updated': what = 'Changed a client file'; break
    case 'visa_client.deleted': what = 'Deleted a client file'; flagged = true; break
    case 'visa_document.uploaded': what = 'Uploaded a document'; break
    case 'visa_document.downloaded': what = 'Downloaded a document'; break
    case 'visa_document.deleted': what = 'Deleted a document'; flagged = true; break
    case 'data.deletion_requested': what = 'Requested deletion of data'; flagged = true; break
    // TEAM-3 — staff, rosters and pay. Figures are never in the log, so none is shown.
    case 'team.pay_changed': what = `Changed pay for ${str(m.staff_name) ?? 'a staff member'}${str(m.from) ? `, from ${str(m.from)!.split('-').reverse().join('/')}` : ''}`; break
    case 'team.permission_changed': what = `${m.on ? 'Gave' : 'Took away'} a manager permission${str(m.staff_name) ? ` for ${str(m.staff_name)}` : ''}`; break
    case 'team.permission_used': what = `${str(m.by_name) ?? 'A manager'}: ${str(m.what) ?? 'used a permission you gave'}`; break
    case 'team.roster_rules_changed': what = 'Changed the roster rules'; break
    case 'team.swap_by_rule': what = `A swap went through by your rule${str(m.what) ? `: ${str(m.what)}` : ''}`; break
    case 'team.staff_imported': what = `Added ${num(m.added) ?? 'some'} staff from a file`; break
    case 'team.paused': what = m.paused === false ? 'Brought someone back from a pause' : 'Paused a staff member'; break
    case 'team.left': what = 'Marked a staff member as left'; break
    case 'team.pay_items_changed': what = 'Changed someone’s allowances or deductions'; break
    case 'team.early_pay_settings': what = 'Changed the early pay settings'; break
    case 'team.early_pay_decided': what = 'Decided an early pay request'; break
    case 'team.document_signed': what = 'A new starter signed a document'; break
    case 'team.onboarding': what = 'Updated a new starter'; break
    case 'team.hiring': what = `Hiring${str(m.what) ? `: ${str(m.what)}` : ''}`; break
    case 'staff.money_details_decided': what = 'Decided a change to someone’s bank or super details'; break
    default: what = row.action.replace(/[._]/g, ' ')
  }
  return {
    id: `a:${row.id}`, at: row.created_at,
    category: AUDIT_CATEGORY[row.action] ?? 'change',
    who, what, where: row.action === 'security.new_sign_in_alert' || row.action === 'security.export_alert' ? null : whereFrom(row),
    flagged, source: 'audit_logs',
  }
}

const OPS_WORDS: Record<string, string> = {
  sale_completed: 'Completed a sale',
  register_opened: 'Opened the register',
  register_closed: 'Closed the register',
  owner_decision_approve: 'Approved a decision',
  owner_decision_decline: 'Declined a decision',
  public_booking_created: 'A customer made a booking online',
}

export function describeActivityLog(row: ActivityLogRow): FeedItem {
  const m = row.metadata ?? {}
  const actor = str(m.staff_name) ?? str(m.actor_name) ?? str(m.actor) ?? null
  const base = OPS_WORDS[row.action_type] ?? row.action_type.replace(/_/g, ' ')
  const desc = str(row.description)
  return {
    id: `o:${row.id}`, at: row.created_at, category: 'operations',
    who: actor ?? 'Your team / POS',
    what: desc && desc !== base ? `${base} — ${desc}` : base,
    where: null, flagged: false, source: 'activity_log',
  }
}

/** Merge newest-first. Stable: equal timestamps keep audit before operations. */
export function mergeFeed(a: FeedItem[], b: FeedItem[], limit: number): FeedItem[] {
  return [...a, ...b]
    .sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0))
    .slice(0, limit)
}
