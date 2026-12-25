'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/**
 * TEAM-3 — the leave calendar. One month at a time, laid out on the real weekdays: who is away, who is asking, the dates the
 * owner blocked out and public holidays. Tap a day to read it in words. It loads its own data, so it no longer depends on
 * which filter the Requests tab happens to be showing.
 */
import { useCallback, useEffect, useState, useRef } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { formatAuDate } from '@/lib/date-au'

interface Leave { id: string; staff_id: string; name: string; leave_type: string; start_date: string; end_date: string; status: string; warnings: string[] }
interface Blackout { id: string; from: string; to: string; reason: string }
interface Data { today: string; from: string; to: string; leave: Leave[]; blackouts: Blackout[]; holidays: Array<{ date: string; name: string }>; can_edit_blackouts: boolean }

const C = { card: 'var(--bg-surface)', up: 'var(--bg-elevated)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.08))', green: 'var(--team-ok, #2E7D5B)', amber: 'var(--team-warn, #B7791F)', red: 'var(--team-bad, #C0392B)' }
const field: React.CSSProperties = { width: '100%', minHeight: 46, borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', background: C.up, color: C.text, padding: '8px 12px', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box' }
const btn: React.CSSProperties = { minHeight: 44, minWidth: 44, borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', background: 'transparent', color: C.text, fontSize: 15, fontFamily: 'inherit', cursor: 'pointer', padding: '0 14px' }
const pad = (n: number) => String(n).padStart(2, '0')
const monthName = (ym: string) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1)).toLocaleDateString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const shiftMonth = (ym: string, n: number) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}` }

export function LeaveCalendar({ today }: { today: string }) {
  const [ym, setYm] = useState(today.slice(0, 7)), [d, setD] = useState<Data | null | 'failed'>(null), [day, setDay] = useState<string | null>(null)
  const [b, setB] = useState({ from: '', to: '', reason: '' }), [busy, setBusy] = useState(false)
  const last = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate()
  const read = useReader(), shown = useRef<string | null>(null)   // which one is on screen: another one's is never left there after a failure
  const load = useCallback(async () => {
    try { setD(await read<Data>(`/api/staff/leave/calendar?from=${ym}-01&to=${ym}-${pad(last)}`, { quiet: 'first' })); shown.current = ym } catch { setD(p => (shown.current === ym && p && p !== 'failed' ? p : 'failed')) }
  }, [ym, last, read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  if (d === 'failed') return <p style={{ color: C.text, fontSize: 14.5 }}>The leave calendar could not be loaded. Reload the page.</p>
  if (!d) return <div aria-busy="true" style={{ height: 240, borderRadius: 12, background: C.card }} />

  const lead = (new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1)).getUTCDay() + 6) % 7
  const cells: Array<string | null> = [...Array.from({ length: lead }, () => null), ...Array.from({ length: last }, (_, i) => `${ym}-${pad(i + 1)}`)]
  const on = (date: string) => d.leave.filter(l => l.start_date <= date && l.end_date >= date)
  const blocked = (date: string) => d.blackouts.find(x => x.from <= date && x.to >= date)
  const holiday = (date: string) => d.holidays.find(h => h.date === date)
  const edit = async (body: Record<string, unknown>) => {
    setBusy(true)
    const r = await saveFetch('/api/staff/leave/calendar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    setBusy(false)
    if (r.ok) { setB({ from: '', to: '', reason: '' }); void load() }
  }
  const month = d.leave.filter(l => l.start_date <= `${ym}-${pad(last)}` && l.end_date >= `${ym}-01`)

  return (
    <div style={{ color: C.text }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
        <button type="button" style={btn} aria-label="Previous month" onClick={() => { setDay(null); setYm(shiftMonth(ym, -1)) }}>‹</button>
        <b style={{ fontSize: 16 }}>{monthName(ym)}</b>
        <button type="button" style={btn} aria-label="Next month" onClick={() => { setDay(null); setYm(shiftMonth(ym, 1)) }}>›</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,minmax(0,1fr))', gap: 3 }}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => <div key={i} style={{ textAlign: 'center', fontSize: 13, color: C.muted, padding: '2px 0' }}>{x}</div>)}
        {cells.map((date, i) => {
          if (!date) return <div key={'e' + i} />
          const away = on(date), ok = away.filter(l => l.status === 'approved').length, ask = away.length - ok, bl = blocked(date), hol = holiday(date)
          const label = `${formatAuDate(date)}${ok ? `, ${ok} away` : ''}${ask ? `, ${ask} asking` : ''}${bl ? ', blocked out' : ''}${hol ? `, ${hol.name}` : ''}`
          return (
            <button key={date} type="button" aria-label={label} aria-pressed={day === date} onClick={() => setDay(day === date ? null : date)}
              style={{ minHeight: 48, borderRadius: 8, padding: '4px 2px', cursor: 'pointer', fontFamily: 'inherit', color: C.text, background: bl ? 'var(--team-bad-soft, rgba(192,57,43,.14))' : C.card, border: `1.5px solid ${day === date ? 'var(--text-primary, #E8EDE7)' : date === d.today ? 'var(--team-accent, rgba(127,184,151,.6))' : C.line}` }}>
              <span style={{ display: 'block', fontSize: 14, fontWeight: date === d.today ? 700 : 400 }}>{Number(date.slice(8))}{hol ? '*' : ''}</span>
              <span style={{ display: 'flex', justifyContent: 'center', gap: 3, minHeight: 12, fontSize: 11, fontWeight: 700 }}>
                {ok > 0 && <span style={{ color: C.green }}>{ok}</span>}{ask > 0 && <span style={{ color: C.amber }}>{ask}?</span>}
              </span>
            </button>
          )
        })}
      </div>
      <p style={{ fontSize: 13.5, color: C.muted, margin: '8px 0 14px', lineHeight: 1.5 }}><b style={{ color: C.green }}>2</b> = away, approved. <b style={{ color: C.amber }}>1?</b> = asking. Red = blocked out by you. * = public holiday.</p>

      {day && (
        <div role="status" style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 12, padding: 12, marginBottom: 14, fontSize: 14.5, lineHeight: 1.5 }}>
          <b>{formatAuDate(day)}</b>
          {holiday(day) && <div>{holiday(day)!.name} (public holiday)</div>}
          {blocked(day) && <div style={{ color: C.red }}>Blocked out: {blocked(day)!.reason || 'no reason given'}</div>}
          {on(day).map(l => <div key={l.id}>{l.name}: {l.status === 'approved' ? 'away' : 'asking'} ({formatAuDate(l.start_date)} to {formatAuDate(l.end_date)})</div>)}
          {!on(day).length && <div style={{ color: C.muted }}>Nobody is away.</div>}
        </div>
      )}

      {month.length > 0 && <div style={{ marginBottom: 16 }}>
        <b style={{ fontSize: 15 }}>This month</b>
        {month.map(l => (
          <div key={l.id} style={{ padding: '8px 0', borderBottom: '1px solid ' + C.line, fontSize: 14.5, lineHeight: 1.45 }}>
            {l.name}: {formatAuDate(l.start_date)} to {formatAuDate(l.end_date)} <span style={{ color: l.status === 'approved' ? C.green : C.amber, fontWeight: 600 }}>{l.status === 'approved' ? 'approved' : 'waiting for you'}</span>
            {l.warnings.map(w => <div key={w} style={{ color: C.muted }}>• {w}</div>)}
          </div>
        ))}
      </div>}

      <b style={{ fontSize: 15 }}>Dates you do not want leave taken</b>
      <p style={{ fontSize: 14, color: C.muted, margin: '4px 0 10px', lineHeight: 1.5 }}>For example the week before Christmas. A request in these dates is not refused: you are warned and you decide.</p>
      {d.blackouts.map(x => (
        <div key={x.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid ' + C.line, fontSize: 14.5 }}>
          <span>{formatAuDate(x.from)} to {formatAuDate(x.to)}{x.reason ? `: ${x.reason}` : ''}</span>
          {d.can_edit_blackouts && <button type="button" style={btn} disabled={busy} onClick={() => void edit({ action: 'remove_blackout', id: x.id })}>Remove</button>}
        </div>
      ))}
      {!d.blackouts.length && <p style={{ fontSize: 14, color: C.muted }}>None set.</p>}
      {d.can_edit_blackouts && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, alignItems: 'end', marginTop: 10 }}>
          <label style={{ fontSize: 14, color: C.muted }}>First day<input type="date" value={b.from} onChange={e => setB(v => ({ ...v, from: e.target.value, to: v.to || e.target.value }))} style={{ ...field, marginTop: 5 }} /></label>
          <label style={{ fontSize: 14, color: C.muted }}>Last day<input type="date" value={b.to} min={b.from} onChange={e => setB(v => ({ ...v, to: e.target.value }))} style={{ ...field, marginTop: 5 }} /></label>
          <label style={{ fontSize: 14, color: C.muted }}>Why (staff do not see this)<input value={b.reason} maxLength={120} onChange={e => setB(v => ({ ...v, reason: e.target.value }))} placeholder="Christmas week" style={{ ...field, marginTop: 5 }} /></label>
          <button type="button" disabled={!b.from || !b.to || busy} onClick={() => void edit({ action: 'add_blackout', ...b })} style={{ minHeight: 46, borderRadius: 10, border: 'none', background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #fff)', fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', opacity: !b.from || !b.to || busy ? 0.55 : 1 }}>{busy ? 'Saving…' : 'Block these dates'}</button>
        </div>
      )}
    </div>
  )
}
