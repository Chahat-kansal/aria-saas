/**
 * TEAM-5 — the hours downloads, at award rates. The figures are the ones on the timesheets page and in a pay run's hours: loadCheckedDays()
 * prices every shift through the one award engine (award-pay.ts). They used to be hours x the base rate, with no weekend, evening or holiday
 * pay, and a missing rate printed as 0.00. A rate that is not on file now says so and is left out of the totals, by name.
 * Server only; the caller has checked the business.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { superRateFor } from './pay-tax'
import type { Checked } from './timesheet-check'
import { loadCheckedDays } from './timesheet-check-load'

export const NO_RATE = 'no rate'
/** A page of timesheets is at most 1,000 rows, so a long period is read a week at a time. */
export async function pricedSheets(businessId: string, from: string, to: string): Promise<Checked[]> {
  const out = new Map<string, Checked>()
  for (let a = from; a <= to; a = addDaysYmd(a, 7)) { const b = addDaysYmd(a, 6); for (const s of (await loadCheckedDays(businessId, a, b < to ? b : to)).sheets) out.set(s.id, s) }
  return [...out.values()]
}

export interface PersonHours { name: string; type: string; hours: number; /** null = at least one shift has no pay rate, so the sum is not known. */ gross_cents: number | null; known_cents: number; unpriced: number; super_cents: number | null }
export async function hoursByPerson(businessId: string, from: string, to: string): Promise<{ rows: PersonHours[]; waiting: number }> {
  const [sheets, staffQ] = await Promise.all([pricedSheets(businessId, from, to), supabaseAdmin.from('staff_members').select('id,employment_type,superannuation_rate').eq('business_id', businessId)])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  const staff = new Map(((staffQ.data ?? []) as Array<{ id: string; employment_type: string | null; superannuation_rate: number | null }>).map(s => [s.id, s]))
  const rows = new Map<string, PersonHours>()
  for (const s of sheets.filter(x => x.approved && x.hours !== null)) {
    const k = s.staff_member_id ?? s.name, m = s.staff_member_id ? staff.get(s.staff_member_id) : undefined
    const r = rows.get(k) ?? { name: s.name, type: (m?.employment_type ?? 'not recorded').replace(/_/g, ' '), hours: 0, gross_cents: 0, known_cents: 0, unpriced: 0, super_cents: 0 }
    r.hours = +(r.hours + (s.hours ?? 0)).toFixed(2)
    if (s.pay_cents === null) r.unpriced++; else r.known_cents += s.pay_cents
    r.gross_cents = r.unpriced ? null : r.known_cents
    r.super_cents = r.unpriced ? null : Math.round(r.known_cents * superRateFor(m?.superannuation_rate) / 100)
    rows.set(k, r)
  }
  return { rows: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name)), waiting: sheets.filter(s => !s.approved && s.hours !== null).length }
}

export const dollars = (c: number | null) => (c === null ? NO_RATE : (c / 100).toFixed(2))
/** What the reader needs to know, printed in the file itself. */
export function exportNotes(rows: PersonHours[], waiting: number): string[] {
  const no = rows.filter(r => r.unpriced)
  return [
    'Pay is at award rates: weekends, evenings, public holidays, overtime and the award’s shortest shift are in it.',
    'Approved hours only.' + (waiting ? ` ${waiting} finished ${waiting === 1 ? 'timesheet is' : 'timesheets are'} still waiting for approval and not in here.` : ''),
    'Before tax. Allowances, paid leave, deductions and tax are worked out in a pay run, not here.',
    ...(no.length ? [`No pay rate on file for some shifts: ${no.map(r => r.name).join(', ')}. Their pay is not known and is not in the totals.`] : []),
  ]
}
/** A cell a spreadsheet cannot mistake for a formula. */
export const cell = (v: string | number) => { const s = String(v), t = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? "'" + s : s; return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
export function totalsOf(rows: PersonHours[]) { const known = rows.filter(r => r.gross_cents !== null); return { hours: +rows.reduce((t, r) => t + r.hours, 0).toFixed(2), gross: known.reduce((t, r) => t + r.gross_cents!, 0), super: known.reduce((t, r) => t + r.super_cents!, 0), missing: rows.length - known.length } }

export function hoursCsv(rows: PersonHours[], waiting: number, from: string, to: string): string {
  const t = totalsOf(rows)
  return [
    [`Hours and pay, ${from} to ${to}`], ...exportNotes(rows, waiting).map(n => [n]), [],
    ['Staff name', 'Employment type', 'Hours worked', 'Average per hour ($)', 'Pay before tax at award rates ($)', 'Super ($)'],
    ...rows.map(r => [r.name, r.type, r.hours.toFixed(2), r.gross_cents === null ? NO_RATE : r.hours ? (r.gross_cents / 100 / r.hours).toFixed(2) : '', dollars(r.gross_cents), dollars(r.super_cents)]),
    [], [t.missing ? `TOTAL, without ${t.missing} with no rate` : 'TOTAL', '', t.hours.toFixed(2), '', dollars(t.gross), dollars(t.super)],
  ].map(r => r.map(cell).join(',')).join('\n')
}
export function weekCsv(sheets: Checked[]): string {
  return [['Staff', 'Date', 'Clock in', 'Clock out', 'Hours', 'Pay at award rates ($)', 'Status'],
    ...sheets.map(s => [s.name, s.date, s.from, s.to ?? 'still on', s.hours === null ? '' : s.hours.toFixed(2), s.hours === null ? '' : dollars(s.pay_cents), s.approved ? 'Approved' : s.running ? 'Active' : 'Waiting']),
  ].map(r => r.map(cell).join(',')).join('\n')
}
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
export function hoursHtml(rows: PersonHours[], waiting: number, from: string, to: string): string {
  const t = totalsOf(rows), money = (c: number | null) => (c === null ? NO_RATE : '$' + dollars(c))
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;font-size:13px;color:#111;margin:40px}h1{font-size:20px;margin-bottom:4px}p{color:#444;margin:3px 0}table{width:100%;border-collapse:collapse;margin-top:20px}th{background:#1a2a1f;color:#fff;text-align:left;padding:8px 10px;font-size:12px}td{padding:7px 10px;border-bottom:1px solid #eee}tr.total td{font-weight:700;border-top:2px solid #333}th:nth-child(n+3),td:nth-child(n+3){text-align:right}</style></head><body><h1>Hours and pay</h1><p><b>${esc(from)} to ${esc(to)}</b></p>${exportNotes(rows, waiting).map(n => `<p>${esc(n)}</p>`).join('')}<table><thead><tr><th>Staff name</th><th>Type</th><th>Hours</th><th>Pay before tax</th><th>Super</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.type)}</td><td>${r.hours.toFixed(2)}</td><td>${money(r.gross_cents)}</td><td>${money(r.super_cents)}</td></tr>`).join('')}<tr class="total"><td>${t.missing ? `Total, without ${t.missing} with no rate` : 'Total'}</td><td></td><td>${t.hours.toFixed(2)}</td><td>${money(t.gross)}</td><td>${money(t.super)}</td></tr></tbody></table></body></html>`
}
