'use client'
/** TEAM-3 — the same week, read by area: who is on the bar on Friday. Reads the roster on screen; changes nothing. */
import type { ShiftEntry } from '@/lib/staff/roster'

const C = { text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.08))' }
const day = (d: string) => new Intl.DateTimeFormat('en-AU', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'))

export default function RosterByArea({ shifts, days, areas, onEdit }: { shifts: ShiftEntry[]; days: string[]; areas: Array<{ id: string; name: string }>; onEdit: (s: ShiftEntry) => void }) {
  const known = new Set(areas.map(a => a.id)), named = [...areas, ...[...new Map(shifts.filter(s => s.area_id && !known.has(s.area_id)).map(s => [s.area_id!, s.area_name ?? 'Another area'])).entries()].map(([id, name]) => ({ id, name }))]
  return <div style={{ padding: 16, color: C.text }}>
    {!named.length && <p style={{ fontSize: 14.5, color: C.muted }}>You have no areas yet. Add them in Roster rules, then pick one on a shift.</p>}
    {days.map(d => { const on = shifts.filter(s => s.start_time.slice(0, 10) === d); return <section key={d} aria-label={day(d)} style={{ borderBottom: '1px solid ' + C.line, padding: '10px 0' }}>
      <b style={{ fontSize: 15.5 }}>{day(d)}</b>
      {!on.length && <p style={{ fontSize: 14.5, color: C.muted, margin: '6px 0' }}>Nobody rostered.</p>}
      {[...named, { id: '', name: 'No area picked' }].map(a => { const here = on.filter(s => (s.area_id ?? '') === a.id).sort((x, y) => x.start_time.localeCompare(y.start_time)); return here.length ? <div key={a.id || 'none'} style={{ marginTop: 6 }}>
        <span style={{ fontSize: 14, color: C.muted }}>{a.name}</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>{here.map(s => <button key={s.id} type="button" onClick={() => onEdit(s)} style={{ minHeight: 44, padding: '0 12px', borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', background: 'transparent', color: C.text, fontSize: 14.5, fontFamily: 'inherit', cursor: 'pointer' }}>{s.staff_name} {s.start_time.slice(11, 16)}–{s.end_time.slice(11, 16)}</button>)}</div>
      </div> : on.length && a.id ? <p key={a.id} style={{ fontSize: 14, color: C.muted, margin: '6px 0 0' }}>{a.name}: nobody</p> : null })}
    </section> })}
  </div>
}
