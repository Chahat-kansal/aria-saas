'use client'
/** TEAM-7 job 8 — on the staff member's own phone: "these hours are right" for one week. */
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'

export function ConfirmWeek({ week, confirmed, onDone }: { week: string; confirmed: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false), [no, setNo] = useState('')
  const send = async () => {
    setBusy(true); setNo('')
    // saveFetch never throws: a dropped connection comes back as a failed answer with its own words.
    const r = await saveFetch('/api/staff/portal/timesheets/confirm', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week_start: week }) })
    const j = await r.json().catch(() => null) as { error?: string } | null
    if (r.ok) onDone(); else setNo(j?.error ?? 'That did not go through. Please try again.')
    setBusy(false)
  }
  return (
    <div style={{ margin: '0 4px 10px' }}>
      <button type="button" data-testid="timecard-confirm" data-week={week} data-state={confirmed ? 'confirmed' : 'waiting'} disabled={confirmed || busy} onClick={() => void send()}
        style={{ minHeight: 44, padding: '0 16px', borderRadius: 12, fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: confirmed ? 'default' : 'pointer', background: confirmed ? '#eef6f1' : '#2D5240', color: confirmed ? '#2D5240' : '#fff', border: '1px solid ' + (confirmed ? '#cfe3d7' : '#2D5240') }}>
        {confirmed ? 'You confirmed these hours' : busy ? 'Saving…' : 'These hours are right'}
      </button>
      {no && <p role="alert" style={{ margin: '6px 0 0', fontSize: 14, color: '#BA7517', lineHeight: 1.45 }}>{no}</p>}
    </div>
  )
}
