'use client'
/** TEAM-3 — type a change to the week in your own words, read what it would do, then use it or not. Nothing is saved from here. */
import { useState } from 'react'
import type { ShiftEntry } from '@/lib/staff/roster'
import { btn, C, card, field, lab, para, row, send } from './hr-ui'

interface Reply { lines: string[]; question: string | null; dropped: number; shifts?: ShiftEntry[]; warns?: string[]; cost?: { known: boolean; change_cents: number | null } | null }
export default function RosterTyped({ weekStart, outletId, shifts, onUse }: { weekStart: string; outletId: string | null; shifts: ShiftEntry[]; onUse: (next: ShiftEntry[]) => void }) {
  const [ask, setAsk] = useState(''), [busy, setBusy] = useState(false), [r, setR] = useState<{ of: ShiftEntry[]; d: Reply } | null>(null)
  const go = async () => { setBusy(true); setR(null); const d = await send('/api/staff/roster/typed', 'POST', { week_start: weekStart, outlet_id: outletId, shifts, ask }) as unknown as Reply | null; setBusy(false); if (d) setR({ of: shifts, d }) }
  // The week was edited by hand after this was worked out, so using it would undo that.
  const stale = !!r && r.of !== shifts, d = r?.d, c = d?.cost?.change_cents
  return <details style={{ ...card, marginBottom: 0 }}><summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer', color: C.text, fontSize: 15, fontWeight: 600 }}>Type a change</summary>
    <label style={lab}>What should change this week?<textarea value={ask} rows={2} maxLength={400} placeholder="Extend Friday closers to 10" onChange={e => setAsk(e.target.value)} style={{ ...field, resize: 'vertical' }} /></label>
    <div style={row}><button type="button" disabled={busy || ask.trim().length < 3} style={{ ...btn(true), opacity: busy || ask.trim().length < 3 ? 0.55 : 1 }} onClick={() => void go()}>{busy ? 'Working it out…' : 'Show me'}</button></div>
    {d && <div role="status" style={{ marginTop: 10 }}>
      {d.question && <p style={{ ...para, color: C.text }}>{d.question}</p>}
      {d.lines.length > 0 && <ul style={{ margin: 0, paddingLeft: 18, color: C.text, fontSize: 15, lineHeight: 1.6 }}>{d.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      {d.lines.length > 0 && d.cost && <p style={para}>{c == null ? 'What it costs is not known: a pay rate is missing.' : c === 0 ? 'Wages stay the same.' : `Wages go ${c > 0 ? 'up' : 'down'} by $${(Math.abs(c) / 100).toFixed(2)}.`}</p>}
      {(d.warns ?? []).map((w, i) => <p key={i} style={{ ...para, color: C.amber }}>{w}</p>)}
      {d.dropped > 0 && <p style={para}>{d.dropped} {d.dropped === 1 ? 'part was' : 'parts were'} left out because {d.dropped === 1 ? 'it did' : 'they did'} not fit this week, or the shift has already started.</p>}
      {stale && <p style={{ ...para, color: C.amber }}>The week has changed since. Press Show me again.</p>}
      {d.shifts && d.lines.length > 0 && <><div style={row}><button type="button" disabled={stale} style={{ ...btn(true), opacity: stale ? 0.55 : 1 }} onClick={() => { onUse(d.shifts!); setR(null); setAsk('') }}>Use {d.lines.length === 1 ? 'this change' : 'these changes'}</button><button type="button" style={btn()} onClick={() => setR(null)}>Leave it</button></div><p style={para}>This puts it on the roster above, unsaved. Save or publish when you are happy.</p></>}
    </div>}
  </details>
}
