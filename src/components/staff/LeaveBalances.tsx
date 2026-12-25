'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/**
 * TEAM-1 — leave balances the owner has set, less approved leave since. Nobody is given a made-up starting figure.
 * TEAM-3 — and leave now builds up by itself from that figure on, with the working shown week by week, and what unused annual
 * leave would cost today. Whole-file rewrite (the screen's structure changed); everything the old one did is still here.
 */
import { useCallback, useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { formatAuDate } from '@/lib/date-au'

interface Row { staff_member_id: string; staff_name: string | null; leave_type: string; opening_balance_days: number; accrued_days: number; taken_days: number; remaining_days: number; as_at: string; built_up_days?: number | null; built_up_hours?: number | null; accrual_note?: string | null }
interface Line { week_start: string; from: string; to: string; ordinary: number; annual: number; personal: number; why: string }
interface Working { status: string; reason: string | null; since: string; until: string; day_hours: number | null; week_hours: number | null; lines: Line[]; ordinary_hours: number; annual_hours: number; personal_hours: number; waiting_hours: number; notes: string[] }
interface Person { id: string; name: string; casual: boolean; employment_type: string | null; start_date: string | null; builds_up: { status: string; reason: string | null }; week_hours: number | null; day_hours: number | null; week_hours_set: number | null; day_hours_set: number | null }
interface Liability { total_cents: number; counted: number; people: Array<{ staff_member_id: string; name: string; hours: number; rate_cents: number; cents: number }>; unknown: Array<{ staff_member_id: string; name: string; why: string }>; notes: string[] }
interface Data { balances: Row[]; not_set: Array<{ id: string; name: string }>; team: Person[]; working?: Record<string, Working>; liability?: Liability; today?: string; rules?: { read_on: string; sources: Record<string, string>; long_service: string } }

const C = { card: 'var(--bg-surface)', up: 'var(--bg-elevated)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.08))' }
const field: React.CSSProperties = { width: '100%', minHeight: 46, borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', background: C.up, color: C.text, padding: '8px 12px', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box' }
const lab: React.CSSProperties = { fontSize: 14, color: C.muted, display: 'block' }
const link: React.CSSProperties = { minHeight: 44, background: 'none', border: 'none', color: 'var(--text-primary, #E8EDE7)', fontSize: 14.5, fontFamily: 'inherit', cursor: 'pointer', padding: '0 2px', textAlign: 'left', textDecoration: 'underline' }
const money = (cents: number) => '$' + ((Number(cents) || 0) / 100).toFixed(2)
const kind = (t: string) => (t === 'annual' ? 'Annual leave' : 'Sick and carer’s leave')

export function LeaveBalances({ businessId }: { businessId: string }) {
  const [d, setD] = useState<Data | null | 'failed'>(null)
  const [f, setF] = useState({ staff_member_id: '', leave_type: 'annual', days: '', as_at: '', day_hours: '', week_hours: '' })
  const [busy, setBusy] = useState(false), [said, setSaid] = useState(''), [open, setOpen] = useState<string | null>(null), [showCost, setShowCost] = useState(false)
  const read = useReader()
  const load = useCallback(async () => { try { setD(await read<Data>(`/api/staff/leave/balances?business_id=${businessId}`, { quiet: 'first' })) } catch { setD(p => (p && p !== 'failed' ? p : 'failed')) } }, [businessId, read])
  useOnDataChanged(() => void load())
  useEffect(() => { if (businessId) void load() }, [businessId, load])
  if (d === 'failed') return <p style={{ color: C.text, fontSize: 14.5 }}>Leave balances could not be loaded. Reload the page.</p>
  if (!d) return <div aria-busy="true" style={{ height: 120, borderRadius: 12, background: C.card }} />
  const who = d.team.find(m => m.id === f.staff_member_id) ?? null
  const needsDay = !!who && who.builds_up.status === 'accrues' && who.day_hours == null
  const save = async (body: Record<string, unknown> = f) => {
    setBusy(true); setSaid('')
    const r = await saveFetch('/api/staff/leave/balances', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    setBusy(false)
    if (r.ok) { setSaid('Saved.'); setF(v => ({ ...v, days: '', day_hours: '', week_hours: '' })); void load() }
  }
  const canSave = !!f.staff_member_id && (f.days.trim() !== '' || f.day_hours.trim() !== '' || f.week_hours.trim() !== '') && !busy
  const li = d.liability
  return (
    <div style={{ color: C.text }}>
      <p style={{ fontSize: 14.5, color: C.muted, lineHeight: 1.5, margin: '0 0 14px' }}>Type one real balance from the last payslip or your accountant, and the date it counts from. From then on Aria adds the leave each person earns from their hours and takes approved leave off. Casual staff do not build up paid leave.</p>

      {li && (li.counted > 0 || li.unknown.length > 0) && (
        <div style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: 14, marginBottom: 16 }}>
          <div style={{ fontSize: 14, color: C.muted }}>Unused annual leave would cost today</div>
          <div style={{ fontSize: 26, fontWeight: 700, fontFamily: 'var(--font-fraunces, Fraunces), serif', fontStyle: 'italic', margin: '2px 0' }}>{li.counted ? money(li.total_cents) : 'Unknown'}</div>
          <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.5 }}>{li.counted} {li.counted === 1 ? 'person' : 'people'} counted at their base rate.{li.unknown.length > 0 && <> Not counted: {li.unknown.map(u => `${u.name} (${u.why})`).join(', ')}.</>}</div>
          <button type="button" style={link} aria-expanded={showCost} onClick={() => setShowCost(v => !v)}>{showCost ? 'Hide the working' : 'Show the working'}</button>
          {showCost && <div style={{ fontSize: 14, lineHeight: 1.6 }}>
            {li.people.map(p => <div key={p.staff_member_id}>{p.name}: {p.hours} h × {money(p.rate_cents)} = <b>{money(p.cents)}</b></div>)}
            {li.notes.map(n => <p key={n} style={{ color: C.muted, margin: '6px 0 0' }}>{n}</p>)}
          </div>}
        </div>
      )}

      <div style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, alignItems: 'end', marginBottom: 16 }}>
        <label style={lab}>Person<select value={f.staff_member_id} onChange={e => setF(v => ({ ...v, staff_member_id: e.target.value }))} style={{ ...field, marginTop: 5 }}><option value="">Pick someone</option>{d.team.map(m => <option key={m.id} value={m.id}>{m.name}{m.casual ? ' (casual)' : ''}</option>)}</select></label>
        <label style={lab}>Kind<select value={f.leave_type} onChange={e => setF(v => ({ ...v, leave_type: e.target.value }))} style={{ ...field, marginTop: 5 }}><option value="annual">Annual leave</option><option value="sick">Sick and carer’s leave</option></select></label>
        <label style={lab}>Balance in days<input inputMode="decimal" value={f.days} onChange={e => setF(v => ({ ...v, days: e.target.value }))} placeholder="12.5" style={{ ...field, marginTop: 5 }} /></label>
        <label style={lab}>Counts from<input type="date" value={f.as_at || d.today || ''} max={d.today} onChange={e => setF(v => ({ ...v, as_at: e.target.value }))} style={{ ...field, marginTop: 5 }} /></label>
        {who && who.builds_up.status === 'accrues' && <>
          <label style={lab}>Hours in a usual day{who.day_hours != null && !who.day_hours_set ? ' (7.6 for full-time)' : ''}<input inputMode="decimal" value={f.day_hours} onChange={e => setF(v => ({ ...v, day_hours: e.target.value }))} placeholder={who.day_hours != null ? String(who.day_hours) : 'for example 6'} style={{ ...field, marginTop: 5 }} /></label>
          <label style={lab}>Agreed hours a week<input inputMode="decimal" value={f.week_hours} onChange={e => setF(v => ({ ...v, week_hours: e.target.value }))} placeholder={who.week_hours != null ? String(who.week_hours) : 'for example 24'} style={{ ...field, marginTop: 5 }} /></label>
        </>}
        <button type="button" disabled={!canSave} onClick={() => void save({ ...f, as_at: f.as_at || d.today })} style={{ minHeight: 46, borderRadius: 10, border: 'none', background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #fff)', fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', opacity: canSave ? 1 : 0.55 }}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
      {who && who.builds_up.status !== 'accrues' && <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, marginTop: -6 }}>{who.builds_up.reason}</p>}
      {needsDay && <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.5, marginTop: -6 }}>{who!.name} is part-time, so tell Aria the hours in their usual day. Leave is earned in hours and this turns it into days.</p>}
      {said && <p role="status" style={{ fontSize: 14, color: 'var(--text-primary, #E8EDE7)' }}>{said}</p>}

      {d.balances.map(b => {
        const key = b.staff_member_id + b.leave_type, w = d.working?.[key], annual = b.leave_type === 'annual'
        const built = b.built_up_days != null ? `${b.built_up_days} built up` : b.built_up_hours ? `${b.built_up_hours} h built up (not yet in days)` : null
        return (
          <div key={key} style={{ padding: '12px 2px', borderBottom: '1px solid ' + C.line }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ minWidth: 0 }}><b style={{ fontSize: 15 }}>{b.staff_name ?? 'Former staff'}</b><span style={{ display: 'block', fontSize: 14, color: C.muted, lineHeight: 1.45 }}>{kind(b.leave_type)}. {b.opening_balance_days} from {formatAuDate(b.as_at)}{built ? `, ${built}` : ''}, {b.taken_days} approved since</span></div>
              <b style={{ fontSize: 17, whiteSpace: 'nowrap', color: b.remaining_days < 0 ? 'var(--team-bad, #C0392B)' : C.text }}>{b.remaining_days} days</b>
            </div>
            {b.accrual_note && <p style={{ fontSize: 14, color: C.muted, margin: '4px 0 0', lineHeight: 1.45 }}>{b.accrual_note}</p>}
            {w && w.status === 'accrues' && <button type="button" style={link} aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>{open === key ? 'Hide the working' : 'How this was worked out'}</button>}
            {w && open === key && (
              <div style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 1.5 }}>
                <p style={{ margin: '0 0 8px', color: C.muted }}>{annual ? '4 weeks a year: 1 hour for every 13 ordinary hours.' : '10 days a year: 1 hour for every 26 ordinary hours.'} {w.day_hours != null ? `A day for ${b.staff_name ?? 'them'} is ${w.day_hours} hours.` : ''}</p>
                {w.lines.map(l => (
                  <div key={l.week_start} style={{ padding: '6px 0', borderTop: '1px solid ' + C.line }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}><span>{formatAuDate(l.from)} to {formatAuDate(l.to)}</span><b style={{ whiteSpace: 'nowrap' }}>+{annual ? l.annual : l.personal} h</b></div>
                    <div style={{ color: C.muted }}>{l.ordinary} ordinary hours: {l.why}</div>
                  </div>
                ))}
                {!w.lines.length && <p style={{ margin: 0, color: C.muted }}>Nothing yet: the figure counts from today.</p>}
                <p style={{ margin: '8px 0 0' }}><b>{w.ordinary_hours} ordinary hours = {annual ? w.annual_hours : w.personal_hours} h{b.built_up_days != null ? ` = ${b.built_up_days} days` : ''}</b></p>
                {w.notes.map(n => <p key={n} style={{ margin: '6px 0 0', color: C.muted }}>{n}</p>)}
              </div>
            )}
          </div>
        )
      })}
      {d.not_set.length > 0 && <div style={{ fontSize: 14.5, color: C.muted, lineHeight: 1.5, marginTop: 12 }}>No balance set, so nothing builds up yet: {d.not_set.map(m => m.name).join(', ')}.
        {d.team.filter(m => d.not_set.some(n => n.id === m.id) && m.start_date && m.builds_up.status === 'accrues').map(m => (
          <div key={m.id}><button type="button" style={link} disabled={busy} onClick={() => { void (async () => { await save({ staff_member_id: m.id, leave_type: 'annual', days: 0, as_at: m.start_date }); await save({ staff_member_id: m.id, leave_type: 'sick', days: 0, as_at: m.start_date }) })() }}>{m.name} started {formatAuDate(m.start_date!)} with nothing owing: start both from 0 on that date</button></div>
        ))}
      </div>}
      {!d.balances.length && !d.not_set.length && <p style={{ fontSize: 14.5, color: C.muted }}>Everyone on the team is casual, so nobody has a paid leave balance.</p>}
      {d.rules && <p style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.5, marginTop: 16 }}>{d.rules.long_service} The rules above are the National Employment Standards as read on <a href={d.rules.sources.annual} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>fairwork.gov.au</a> on {formatAuDate(d.rules.read_on)}. An award or agreement can give more; check yours.</p>}
    </div>
  )
}
