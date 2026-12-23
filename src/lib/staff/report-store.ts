/**
 * TEAM-3 — reports the owner saved, and the ones that are emailed. A schedule is a row in the existing aria_scheduled_reports,
 * sent by the job that already sends the others (api/crons/aria-intelligence, 6 pm). It goes only to the owner's own sign-in
 * address, because these reports hold wages. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { STAFF_REPORT } from '@/lib/reports/schedule-due'
import { formatAuDate } from '@/lib/date-au'
import { cellWords, checkDef, READY, runReport, toCsv, type ReportDef, type Result, type SavedReport } from './report-builder'
import { loadReport } from './report-data'

interface Doc { saved: SavedReport[] }
const normalise = (raw: unknown): Doc => { const s = (raw as { saved?: unknown } | null)?.saved; return { saved: (Array.isArray(s) ? s : []).filter((r): r is SavedReport => !!r && typeof r.id === 'string' && typeof r.name === 'string' && !!r.def && checkDef(r.def) === null) } }
export const loadSaved = async (bid: string): Promise<SavedReport[]> => normalise((await loadDoc(bid, 'team_reports')).config).saved
export async function saveReport(bid: string, r: SavedReport): Promise<string | null> {
  const { result } = await mutateDoc<Doc, string>(bid, 'team_reports', normalise, d => {
    const others = d.saved.filter(x => x.id !== r.id)
    return others.length >= 40 ? { doc: d, result: 'You have 40 saved reports. Take one off the list first.' } : { doc: { saved: [...others, r] }, result: '' }
  })
  return result || null
}
export const dropReport = (bid: string, id: string) => mutateDoc<Doc>(bid, 'team_reports', normalise, d => ({ doc: { saved: d.saved.filter(x => x.id !== id) } }))
export const reportById = async (bid: string, id: string): Promise<SavedReport | undefined> => READY.find(r => r.id === id) ?? (await loadSaved(bid)).find(r => r.id === id)

export interface Built { result: Result; notes: string[]; period: { from: string; to: string } | null }
export async function buildReport(bid: string, def: ReportDef, now = new Date()): Promise<Built | { error: string }> {
  const bad = checkDef(def)
  if (bad) return { error: bad }
  const d = await loadReport(bid, def, now)
  return 'error' in d ? d : { result: runReport(def, d.rows), notes: d.notes, period: d.period }
}

export interface Schedule { id: string; report_id: string; frequency: string; day: number; to: string }
export async function loadSchedules(bid: string): Promise<Schedule[]> {
  const { data, error } = await supabaseAdmin.from('aria_scheduled_reports').select('id,frequency,send_on_days,recipients,deliverable_spec').eq('business_id', bid).eq('report_type', STAFF_REPORT).eq('is_active', true)
  if (error) throw new Error('aria_scheduled_reports read failed: ' + error.message)
  return ((data ?? []) as Array<{ id: string; frequency: string; send_on_days: number[] | null; recipients: string[] | null; deliverable_spec: { report_id?: string } | null }>).map(r => ({ id: r.id, report_id: r.deliverable_spec?.report_id ?? '', frequency: r.frequency, day: r.send_on_days?.[0] ?? 1, to: r.recipients?.[0] ?? '' }))
}
/** Turns emailing on, changes it, or (frequency null) turns it off. Off keeps the row, switched off. */
export async function setSchedule(bid: string, report: SavedReport, frequency: 'weekly' | 'monthly' | null, day: number, to: string): Promise<string | null> {
  const cur = (await loadSchedules(bid)).filter(s => s.report_id === report.id), row = { name: report.name, frequency, send_on_days: [day], recipients: [to] }
  if (cur.length) {
    const { error } = await supabaseAdmin.from('aria_scheduled_reports').update(frequency ? row : { is_active: false }).eq('business_id', bid).in('id', cur.map(c => c.id))
    return error?.message ?? null
  }
  if (!frequency) return null
  const { error } = await supabaseAdmin.from('aria_scheduled_reports').insert({ ...row, business_id: bid, report_type: STAFF_REPORT, send_at_hour: 18, is_active: true, deliverable_spec: { report_id: report.id } })
  return error?.message ?? null
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
const SHOWN = 60
export function reportEmail(name: string, b: Built): { subject: string; html: string; csv: string } {
  const td = 'padding:6px 8px;border-bottom:1px solid #e5e7eb;font-size:13px;text-align:left', cols = b.result.columns, dates = b.period ? `${formatAuDate(b.period.from)} to ${formatAuDate(b.period.to)}` : 'as it stands today'
  const line = (cells: Built['result']['rows'][number], w = '') => '<tr>' + cells.map((c, i) => `<td style="${td};${w}">${w && i === 0 ? 'Total' : w && !(cols[i].agg || cols[i].derived) ? '' : esc(cellWords(c, cols[i]))}</td>`).join('') + '</tr>'
  const html = `<!doctype html><html lang="en-AU"><body style="margin:0;padding:24px 12px;background:#f3f4f6;font-family:Arial,sans-serif;color:#111827"><div style="max-width:720px;margin:0 auto;background:#fff;border-radius:12px;padding:20px"><h1 style="font-size:19px;margin:0 0 4px">${esc(name)}</h1><p style="font-size:14px;margin:0 0 14px;color:#374151">${esc(dates)}</p>${b.result.rows.length ? `<table style="border-collapse:collapse;width:100%"><tr>${cols.map(c => `<th style="${td};font-weight:700">${esc(c.label)}</th>`).join('')}</tr>${b.result.rows.slice(0, SHOWN).map(r => line(r)).join('')}${b.result.totals ? line(b.result.totals, 'font-weight:700') : ''}</table>${b.result.rows.length > SHOWN ? `<p style="font-size:13px">The first ${SHOWN} of ${b.result.rows.length} lines. All of them are in the attached file.</p>` : ''}` : '<p style="font-size:14px">Nothing on record for this.</p>'}${b.notes.map(n => `<p style="font-size:13px;color:#374151;margin:10px 0 0">${esc(n)}</p>`).join('')}<p style="font-size:12px;color:#6b7280;margin:18px 0 0">You asked for this in Staff, Reports. Turn it off there.</p></div></body></html>`
  return { subject: `${name}, ${dates}`, html, csv: toCsv(b.result) }
}
/** Called by the existing report job for a row of type 'staff_report'. true = sent. */
export async function sendStaffReport(bid: string, spec: unknown, recipients: string[], now = new Date()): Promise<boolean> {
  const id = String((spec as { report_id?: unknown } | null)?.report_id ?? ''), report = await reportById(bid, id)
  if (!report) throw new Error('that saved report no longer exists')
  const key = process.env.RESEND_API_KEY
  if (!key) return false
  const b = await buildReport(bid, report.def, now)
  if ('error' in b) throw new Error(b.error)
  const m = reportEmail(report.name, b)
  const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: 'Aria <aria@ariaos.site>', to: recipients, subject: m.subject, html: m.html, attachments: [{ content: Buffer.from('\ufeff' + m.csv, 'utf8').toString('base64'), filename: report.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.csv', type: 'text/csv', disposition: 'attachment' }] }) })
  if (!res.ok) throw new Error('email refused: ' + res.status)
  return true
}
