'use client'
/** TEAM-4 — the downloads that lived on the second timesheets list on the Staff page: this week, or any dates for payroll. */
import { useState } from 'react'
import { weekDatesFrom } from '@/lib/staff/schedule-week'
import { btn, field } from '@/components/staff/hr-ui'

export default function TimesheetExport({ week }: { week: string }) {
  const [exportStart, setExportStart] = useState(''), [exportEnd, setExportEnd] = useState(''), [exporting, setExporting] = useState(false), [note, setNote] = useState('')
  const save = async (url: string, name: string) => {
    setNote(''); setExporting(true)
    const r = await fetch(url).catch(() => null)
    setExporting(false)
    if (!r?.ok) { const d = await r?.json().catch(() => ({})) as { error?: string } | undefined; setNote(d?.error ?? 'That did not download. Try again.'); return }
    // With no PDF maker on the server the answer is a web page: save it as one, not as a PDF that will not open.
    const page = name.endsWith('.pdf') && (r.headers.get('content-type') ?? '').includes('html')
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = page ? name.replace(/pdf$/, 'html') : name; a.click()
    if (page) setNote('The PDF could not be made, so it was saved as a web page. Open it and print it.')
  }
  // TEAM-5 — both files come from the server, priced by the award engine. This one used to be hours x base rate, worked out here.
  const csvExport = () => save(`/api/pos/timesheets/export?start_date=${week}&end_date=${weekDatesFrom(week)[6]}&format=csv&detail=1`, `timesheets-${week}.csv`)
  const exportPayroll = async (format: 'csv' | 'pdf') => {
    if (!exportStart || !exportEnd) { setNote('Choose a start and an end date first.'); return }
    await save('/api/pos/timesheets/export?start_date=' + exportStart + '&end_date=' + exportEnd + '&format=' + format, 'payroll-' + exportStart + '-to-' + exportEnd + '.' + format)
  }

  return (
    <details style={{ marginBottom: 16 }}>
      <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontSize: 14.5, fontWeight: 600, cursor: 'pointer' }}>Download hours</summary>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', paddingTop: 6 }}>
        <button type="button" onClick={() => void csvExport()} disabled={exporting} style={btn()}>This week (CSV)</button>
        <label style={{ fontSize: 14 }}>From<input type="date" value={exportStart} onChange={e => setExportStart(e.target.value)} style={field} /></label>
        <label style={{ fontSize: 14 }}>To<input type="date" value={exportEnd} onChange={e => setExportEnd(e.target.value)} style={field} /></label>
        <button type="button" onClick={() => void exportPayroll('csv')} disabled={exporting} style={btn(true)}>Payroll CSV</button>
        <button type="button" onClick={() => void exportPayroll('pdf')} disabled={exporting} style={btn()}>Payroll PDF</button>
      </div>
      <p style={{ fontSize: 14, margin: '8px 0 0' }}>Pay is at award rates, the same as this page. A shift with no pay rate on file says so and is left out of the totals.</p>
      {(note || exporting) && <p role="status" style={{ fontSize: 14, margin: '8px 0 0' }}>{exporting ? 'Getting it ready…' : note}</p>}
    </details>
  )
}
