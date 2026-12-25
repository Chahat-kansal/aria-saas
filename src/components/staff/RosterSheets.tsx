'use client'
/** TEAM-5 — sheets for one person on the schedule: time off put straight on the roster, and the weeks they repeat. And who changed the week. */
import { useEffect, useState } from 'react'
import { addDays, dayName, dayShort, timesOf } from '@/lib/staff/dayline'
import type { LinePerson } from '@/lib/staff/dayline-load'
import type { ShiftEntry } from '@/lib/staff/roster'
import { mondayBefore, type Pattern, type PatternShift } from '@/lib/staff/roster-pattern'
import type { HistoryEntry } from '@/lib/staff/roster-history'
import { offDuring } from '@/lib/staff/time-off'
import { useReader } from '@/lib/query/use-read'
import { btn, field, lab, para, row, send, Switch } from './hr-ui'
import { L } from './dayline-bits'
import { OwnerSheet } from './NeedsYou'
import { alert14, full, openWords, type RosterTools } from './ShiftTools'

const KINDS: Array<[string, string]> = [['annual', 'Annual leave'], ['sick', 'Sick leave'], ['personal', 'Personal or carer’s leave'], ['compassionate', 'Compassionate leave'], ['parental', 'Parental leave'], ['long_service', 'Long service leave'], ['unpaid', 'Unpaid time off'], ['other', 'Other']]
const s_ = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`

export function TimeOffSheet({ p, day, shifts, owner, tools, onClose }: { p: LinePerson; day: string; shifts: ShiftEntry[]; owner: boolean; tools: RosterTools; onClose: () => void }) {
  const [f, setF] = useState({ kind: 'annual', from: day, to: day, note: '', days: '' }), [part, setPart] = useState(false), [w, setW] = useState({ from: '09:00', to: '12:00' }), [open, setOpen] = useState(false), [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(v => ({ ...v, [k]: e.target.value }))
  const to = part ? f.from : f.to, bad = !f.from || !to || to < f.from || (part && !(w.from < w.to)), hit = bad ? [] : shifts.filter(s => s.staff_member_id === p.id && !s.absent && offDuring({ start_date: f.from, end_date: to, part: part ? w : null }, s.start_time, s.end_time))
  const go = async () => {
    setBusy(true)
    if (tools.dirty && !(await tools.save())) { setBusy(false); return }
    const r = await send('/api/staff/roster/time-off', 'POST', { staff_id: p.id, from: f.from, to, leave_type: f.kind, part: part ? w : null, note: f.note.trim() || null, days: f.days.trim() ? Number(f.days) : null, ...(open ? { open } : {}) }) as { days: number | null; empty: number; changed: number; missed: string[]; open: number } | null
    setBusy(false)
    if (!r) return
    tools.reload([`Time off is on for ${p.first}.`, r.empty ? `${s_(r.empty, 'shift')} now ${r.empty === 1 ? 'needs' : 'need'} someone.` : '', r.changed ? `${s_(r.changed, 'shift')} cut back.` : '', r.days === null ? 'How much of a day it was is not known: set their usual day on their record.' : `${s_(r.days, 'day')} off their record.`, r.missed.length ? `Not changed: ${r.missed.join('; ')}.` : ''].filter(Boolean).join(' ') + openWords(r.open)); onClose()
  }
  return <OwnerSheet title={`Time off for ${p.first}`} onClose={onClose}>
    <label style={lab}>Kind<select value={f.kind} onChange={set('kind')} style={field}>{KINDS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
    <div role="group" aria-label="How long" style={row}><button type="button" aria-pressed={!part} style={{ ...btn(!part), flex: 1 }} onClick={() => setPart(false)}>Whole days</button><button type="button" aria-pressed={part} style={{ ...btn(part), flex: 1 }} onClick={() => setPart(true)}>Part of a day</button></div>
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
      <label style={{ ...lab, ...(part ? { gridColumn: '1 / -1' } : {}) }}>{part ? 'Day' : 'First day'}<input type="date" value={f.from} onChange={e => setF(v => ({ ...v, from: e.target.value, to: v.to < e.target.value ? e.target.value : v.to }))} style={field} /></label>
      {part ? <><label style={lab}>From<input type="time" value={w.from} onChange={e => setW(v => ({ ...v, from: e.target.value }))} style={field} /></label><label style={lab}>Until<input type="time" value={w.to} onChange={e => setW(v => ({ ...v, to: e.target.value }))} style={field} /></label></>
        : <label style={lab}>Last day<input type="date" min={f.from} value={f.to} onChange={set('to')} style={field} /></label>}
      <label style={lab}>Days to count (optional)<input inputMode="decimal" value={f.days} onChange={e => setF(v => ({ ...v, days: e.target.value.replace(/[^\d.]/g, '') }))} placeholder="Worked out" style={field} /></label>
      <label style={lab}>Note (optional)<input value={f.note} onChange={set('note')} maxLength={300} style={field} /></label>
    </div>
    {hit.length > 0 && <p style={alert14}>{part ? 'Cut back' : 'Left empty'} this week: {hit.map(s => `${dayName(s.start_time.slice(0, 10))}, ${timesOf(s)}`).join('; ')}.</p>}
    {owner && <div style={{ marginTop: 10 }}><Switch on={open} label="Make an open shift for each gap" help="Staff who are free can ask for them in their app." flip={setOpen} /></div>}
    <p style={para}>It is recorded as approved leave, the same as on the Leave page, and shows on the roster straight away. Nobody is texted or emailed.</p>
    <button type="button" disabled={bad || busy} style={{ ...full, opacity: bad || busy ? .5 : 1 }} onClick={() => void go()}>{busy ? 'Saving…' : tools.dirty ? 'Save my changes and put time off on' : 'Put time off on'}</button>
  </OwnerSheet>
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
type Report = { weeks: Array<{ week: string; added: number; taken_off: number; skipped: Array<{ day: string; why: string }>; left: string | null }> }
export function PatternSheet({ p, week, today, shifts, site, tools, onClose }: { p: LinePerson; week: string; today: string; shifts: ShiftEntry[]; site: string | null; tools: RosterTools; onClose: () => void }) {
  const read = useReader(), [got, setGot] = useState<{ pattern: Pattern | null; auto: boolean; owner: boolean } | null | 'failed'>(null), [f, setF] = useState<{ weeks: number; start: string; end: string; shifts: PatternShift[] }>({ weeks: 1, start: '', end: '', shifts: [] }), [busy, setBusy] = useState(false), [report, setReport] = useState<Report | null>(null)
  const from = addDays(mondayBefore(today), 7)
  useEffect(() => {
    let on = true
    read<{ pattern: Pattern | null; auto: boolean; owner: boolean }>(`/api/staff/roster/pattern?staff_id=${encodeURIComponent(p.id)}`, { quiet: true }).then(j => { if (!on) return; setGot(j); setF(j.pattern ? { weeks: j.pattern.weeks, start: j.pattern.start, end: j.pattern.end ?? '', shifts: j.pattern.shifts } : v => ({ ...v, start: from })) }).catch(() => { if (on) setGot('failed') })
    return () => { on = false }
  }, [p.id, read, from])
  const mine = shifts.filter(s => s.staff_member_id === p.id && !s.absent), useThis = () => setF(v => ({ ...v, shifts: [...v.shifts.filter(s => s.week !== 0), ...mine.map(s => ({ week: 0, day: Math.round((Date.parse(s.start_time.slice(0, 10)) - Date.parse(week)) / 86_400_000), start: s.start_time.slice(11, 16), end: s.end_time.slice(11, 16), break_minutes: Number(s.break_minutes) || 0, area_id: s.area_id ?? null, area_name: s.area_name ?? null, role: s.role ?? null }))] }))
  const edit = (i: number, x: Partial<PatternShift>) => setF(v => ({ ...v, shifts: v.shifts.map((s, j) => (j === i ? { ...s, ...x } : s)) }))
  const post = async (body: Record<string, unknown>) => { setBusy(true); const r = await send('/api/staff/roster/pattern', 'POST', body); setBusy(false); return r }
  const save = async () => { if (tools.dirty && !(await tools.save())) return; const r = await post({ action: 'save', staff_id: p.id, weeks_ahead: 4, pattern: { ...f, end: f.end || null, outlet_id: site, shifts: f.shifts.filter(s => s.week < f.weeks) } }); if (r) setReport(r as unknown as Report) }
  const clear = async () => { if (!confirm(`Take away ${p.first}’s pattern? Its shifts come off weeks nobody has been shown. Shifts you changed yourself stay.`)) return; if (tools.dirty && !(await tools.save())) return; if (await post({ action: 'clear', staff_id: p.id })) { tools.reload(`${p.first} has no repeating pattern now.`); onClose() } }
  if (report) return <OwnerSheet title={`${p.first}’s pattern is saved`} onClose={() => { tools.reload('The pattern is on the drafts.'); onClose() }}>
    {report.weeks.map(w => <p key={w.week} style={w.left || w.skipped.length ? alert14 : para}><b style={{ color: L.text }}>{dayShort(w.week)}:</b> {w.left ?? `${s_(w.added, 'shift')} added${w.taken_off ? `, ${w.taken_off} old ${w.taken_off === 1 ? 'one' : 'ones'} taken off` : ''}.`}{w.skipped.map(x => ` ${dayName(x.day)} was left out: ${x.why}.`).join('')}</p>)}
    {!report.weeks.length && <p style={para}>It starts later than the weeks Aria can fill now.</p>}
    <p style={para}>These are drafts. Staff see them when you publish each week.</p>
    <button type="button" style={full} onClick={() => { tools.reload('The pattern is on the drafts.'); onClose() }}>Done</button>
  </OwnerSheet>
  return <OwnerSheet title={`${p.first}’s repeating weeks`} onClose={onClose}>
    {got === null ? <p style={para} role="status">Getting their pattern…</p> : got === 'failed' ? <p style={para} role="alert">Their pattern could not be loaded. Close this and try again.</p> : <>
      <p style={para}>The same shifts, over and over. Saving fills the next 4 weeks of drafts. A week staff can already see is never touched, and a shift you change yourself stays changed.</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <label style={{ ...lab, gridColumn: '1 / -1' }}>It repeats every<select value={f.weeks} onChange={e => setF(v => ({ ...v, weeks: Number(e.target.value) }))} style={field}>{[1, 2, 3, 4].map(k => <option key={k} value={k}>{k === 1 ? 'week' : `${k} weeks`}</option>)}</select></label>
        <label style={lab}>Starts<input type="date" value={f.start} onChange={e => setF(v => ({ ...v, start: e.target.value }))} style={field} /></label>
        <label style={lab}>Ends (optional)<input type="date" min={f.start} value={f.end} onChange={e => setF(v => ({ ...v, end: e.target.value }))} style={field} /></label>
      </div>
      {mine.length > 0 && <div style={row}><button type="button" style={btn()} onClick={useThis}>Use {p.first}’s shifts from this week</button></div>}
      {Array.from({ length: f.weeks }, (_, k) => <section key={k} aria-label={`Week ${k + 1}`} style={{ marginTop: 12 }}>
        {f.weeks > 1 && <h3 style={{ fontSize: 15.5, margin: '0 0 4px' }}>Week {k + 1}</h3>}
        {f.shifts.map((s, i) => ({ s, i })).filter(x => x.s.week === k).sort((a, b) => a.s.day - b.s.day).map(({ s, i }) => <div key={i} data-pattern-shift style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, alignItems: 'end', padding: '8px 0', borderTop: '1px solid ' + L.line }}>
          <label style={{ ...lab, gridColumn: '1 / 3', marginTop: 0 }}>Day<select value={s.day} onChange={e => edit(i, { day: Number(e.target.value) })} style={field}>{DAYS.map((d, j) => <option key={d} value={j}>{d}</option>)}</select></label>
          <button type="button" style={btn()} aria-label={`Remove ${DAYS[s.day]}`} onClick={() => setF(v => ({ ...v, shifts: v.shifts.filter((_, j) => j !== i) }))}>Remove</button>
          <label style={{ ...lab, marginTop: 0 }}>Start<input type="time" value={s.start} onChange={e => edit(i, { start: e.target.value })} style={field} /></label>
          <label style={{ ...lab, marginTop: 0 }}>Finish<input type="time" value={s.end} onChange={e => edit(i, { end: e.target.value })} style={field} /></label>
          <label style={{ ...lab, marginTop: 0 }}>Break<input inputMode="numeric" aria-label="Break, minutes" value={s.break_minutes} onChange={e => edit(i, { break_minutes: Number(e.target.value.replace(/\D/g, '')) || 0 })} style={field} /></label>
        </div>)}
        <button type="button" style={{ ...btn(), marginTop: 6 }} onClick={() => setF(v => { const used = v.shifts.filter(s => s.week === k).map(s => s.day), d = [0, 1, 2, 3, 4, 5, 6].find(x => !used.includes(x)) ?? 0; return { ...v, shifts: [...v.shifts, { week: k, day: d, start: '09:00', end: '15:00', break_minutes: 30, area_id: null, area_name: null, role: null }] } })}>Add a day</button>
      </section>)}
      <button type="button" disabled={busy || !f.start || !f.shifts.some(s => s.week < f.weeks)} style={{ ...full, opacity: busy || !f.start || !f.shifts.some(s => s.week < f.weeks) ? .5 : 1 }} onClick={() => void save()}>{busy ? 'Saving…' : 'Save and fill the next 4 weeks'}</button>
      {got.pattern && <button type="button" disabled={busy} style={{ ...btn(), width: '100%', marginTop: 8 }} onClick={() => void clear()}>Take the pattern away</button>}
      {got.owner && <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid ' + L.line }}><Switch on={got.auto} disabled={busy} label="Keep everyone’s patterns filled by itself" help="Each day Aria fills drafts 4 weeks ahead for every pattern you have set. Off, you press save here again. It never publishes." flip={v => void post({ action: 'auto', on: v }).then(r => { if (r) setGot({ ...got, auto: v }) })} /></div>}
    </>}
  </OwnerSheet>
}

export function HistorySheet({ week, site, onClose }: { week: string; site: string | null; onClose: () => void }) {
  const read = useReader(), [d, setD] = useState<HistoryEntry[] | null | 'failed'>(null)
  useEffect(() => { let on = true; read<{ entries: HistoryEntry[] }>(`/api/staff/roster/history?week_start=${week}${site ? `&outlet_id=${site}` : ''}`, { quiet: true }).then(j => { if (on) setD(j.entries) }).catch(() => { if (on) setD('failed') }); return () => { on = false } }, [week, site, read])
  return <OwnerSheet title="Who changed this week" onClose={onClose}>
    {d === null ? <p style={para} role="status">Getting the changes…</p> : d === 'failed' ? <p style={para} role="alert">The changes could not be loaded. Close this and try again.</p> : !d.length ? <p style={para}>Nothing recorded yet. Changes are kept from today on.</p>
      : d.map((e, i) => <div key={i} style={{ padding: '10px 0', borderTop: '1px solid ' + L.line }}><b style={{ fontSize: 15 }}>{e.by}</b><span style={{ display: 'block', fontSize: 14, color: L.muted }}>{new Date(e.at).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
        <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 14.5, lineHeight: 1.5 }}>{e.changes.map((c, j) => <li key={j}>{[c.day ? dayShort(c.day) : '', c.staff].filter(Boolean).join(', ')}{c.staff ? ': ' : ''}{c.what}</li>)}{e.more > 0 && <li>and {e.more} more</li>}</ul></div>)}
    <p style={para}>Changes you save to a week staff can already see are listed when you publish them.</p>
  </OwnerSheet>
}
