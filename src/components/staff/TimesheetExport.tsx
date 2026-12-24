'use client'
import { useReader } from '@/lib/query/use-read'
import { downloadFile } from '@/lib/api/download'
/** TEAM-4 — the downloads that lived on the second timesheets list on the Staff page: this week, or any dates for payroll. */
import { useState } from 'react'
import { reportBrowserExport } from '@/lib/security/export-beacon'
import { localWallClock } from '@/lib/staff/award-pay'
import { venueDayWindow, weekDatesFrom } from '@/lib/staff/schedule-week'
import { btn, field } from '@/components/staff/hr-ui'

interface TS { staff_name: string; clock_in: string; clock_out: string | null; total_minutes: number | null; pay_rate_cents?: number; approved: boolean }
const q = (w: { from: string; to: string }) => `from=${encodeURIComponent(w.from)}&to=${encodeURIComponent(w.to)}`

export default function TimesheetExport({ bid, week, tz }: { bid: string; week: string; tz: string | null }) {
  const [exportStart, setExportStart] = useState(''), [exportEnd, setExportEnd] = useState(''), [exporting, setExporting] = useState(false), [note, setNote] = useState('')
  const read = useReader()
  const wall = (iso: string) => localWallClock(iso, tz ?? 'Australia/Melbourne')
  const csvExport = async () => {
    let sessions: TS[]
    try { sessions = (await read<{ sessions?: TS[] }>(`/api/pos/timesheets?${q(venueDayWindow(week, weekDatesFrom(week)[6], tz))}`, { what: 'the timesheets', quiet: true, fresh: true })).sessions ?? [] } catch { setNote('The timesheets could not be read, so nothing was downloaded.'); return }
    setNote('')
    const rows = [['Staff', 'Clock In', 'Clock Out', 'Hours', 'Rate ($/hr)', 'Cost', 'Status'],
      ...sessions.map(s => { const h = (s.total_minutes ?? 0) / 60; const r = (s.pay_rate_cents ?? 0) / 100; return [s.staff_name, wall(s.clock_in).replace('T', ' '), s.clock_out ? wall(s.clock_out).replace('T', ' ') : '', h.toFixed(2), r.toFixed(2), (h * r).toFixed(2), s.approved ? 'Approved' : 'Pending'] })]
    const a = document.createElement('a'); a.href = 'data:text/csv,' + encodeURIComponent(rows.map(r => r.join(',')).join('\n')); a.download = `timesheets-${week}.csv`; a.click()
    reportBrowserExport({ businessId: bid, kind: 'staff', rowCount: sessions.length, source: `Staff timesheets CSV (week of ${week})` }) // SCAM-FIX-1 P5
  }
  const exportPayroll = async (format: 'csv' | 'pdf') => {
    if (!exportStart || !exportEnd) { setNote('Choose a start and an end date first.'); return }
    setNote('')
    setExporting(true)
    const url = '/api/pos/timesheets/export?start_date=' + exportStart + '&end_date=' + exportEnd + '&format=' + format
    const file = await downloadFile(url)
    if ('error' in file) { setNote(file.error); setExporting(false); return }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file.blob); a.download = 'payroll-' + exportStart + '-to-' + exportEnd + '.' + format; a.click()
    setExporting(false)
  }

  return (
    <details style={{ marginBottom: 16 }}>
      <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontSize: 14.5, fontWeight: 600, cursor: 'pointer' }}>Download hours</summary>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', paddingTop: 6 }}>
        <button type="button" onClick={() => void csvExport()} style={btn()}>This week (CSV)</button>
        <label style={{ fontSize: 14 }}>From<input type="date" value={exportStart} onChange={e => setExportStart(e.target.value)} style={field} /></label>
        <label style={{ fontSize: 14 }}>To<input type="date" value={exportEnd} onChange={e => setExportEnd(e.target.value)} style={field} /></label>
        <button type="button" onClick={() => void exportPayroll('csv')} disabled={exporting} style={btn(true)}>Payroll CSV</button>
        <button type="button" onClick={() => void exportPayroll('pdf')} disabled={exporting} style={btn()}>Payroll PDF</button>
      </div>
      {(note || exporting) && <p role="status" style={{ fontSize: 14, margin: '8px 0 0' }}>{exporting ? 'Getting it ready…' : note}</p>}
    </details>
  )
}
