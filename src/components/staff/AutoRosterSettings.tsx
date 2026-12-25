'use client'
/** TEAM-5 — the roster that builds itself: the owner's switches, the jobs sales do not show, contracted hours, and what Aria noticed. */
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { dayName, type AutoRoster, type Noticed } from '@/lib/staff/auto-roster'
import { formatAuDate } from '@/lib/date-au'
import { btn, C, card, field, lab, para, row, send, Switch } from './hr-ui'

interface Data { settings: Omit<AutoRoster, 'builds'>; noticed: Noticed[]; next: { day: string; week: string; notice_days: number }; award_notice_days: number | null; people: Array<{ id: string; name: string; type: string | null; contract: number | null; on_file: number | null }> }
const DAYS: Array<[number, string]> = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']]
const URL = '/api/staff/roster/auto', head = { fontSize: 16 } as const
const daysWord = (d: number[]) => (d.length === 7 ? 'Every day' : DAYS.filter(([n]) => d.includes(n)).map(([, w]) => w).join(', '))
const half = (a: number, z: number) => Array.from({ length: (z - a) * 2 + 1 }, (_, i) => { const m = a * 60 + i * 30; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${m % 60 ? '30' : '00'}` })

export default function AutoRosterSettings({ jobs }: { jobs: string[] }) {
  const r = useRead<Data>(URL, { what: 'the automatic roster', quiet: true }), d = r.data, [busy, setBusy] = useState(false)
  if (r.error && !d) return <p style={para}>This could not be loaded. Reload the page.</p>
  if (!d) return <div aria-busy="true" style={{ height: 180, borderRadius: 12, background: C.card }} />
  const s = d.settings, act = async (b: Record<string, unknown>) => { setBusy(true); const ok = await send(URL, 'POST', b); setBusy(false); if (ok) await r.reload(); return !!ok }
  const set = (b: Record<string, unknown>) => void act({ action: 'settings', ...b })
  const late = d.award_notice_days !== null && d.next.notice_days < d.award_notice_days
  return <>
    <section style={card}><b style={head}>Build the roster by itself</b>
      <Switch on={s.on} disabled={busy} label="Aria builds the week on a day I pick" help="From 5 am that day. It is a draft: your staff see nothing until you publish. A week that already has shifts on it is left alone." flip={v => set({ on: v })} />
      {s.on && <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '0 12px' }}>
          <label style={lab}>Build it every<select value={s.build_dow} disabled={busy} onChange={e => set({ build_dow: Number(e.target.value) })} style={field}>{DAYS.map(([n]) => <option key={n} value={n}>{dayName(n)}</option>)}</select></label>
          <label style={lab}>For<select value={s.ahead} disabled={busy} onChange={e => set({ ahead: Number(e.target.value) })} style={field}><option value={1}>the next week</option><option value={2}>the week after next</option></select></label>
        </div>
        <p data-next style={{ ...para, color: C.text }}>Next: {formatAuDate(d.next.day)}, for the week of {formatAuDate(d.next.week)}.</p>
        {s.last && <p style={para}>Last time, for the week of {formatAuDate(s.last.week)}: {s.last.said}</p>}
        <Switch on={s.publish} disabled={busy} label="Publish it by itself too" help="Your staff are told by email and text message, the same as when you press Publish. It waits for you if you have changed the week, if any hours are short, or if the roster check finds anything." flip={v => { if (!v || confirm('Aria will publish the roster and tell your staff by email and text message, without asking you first. Switch it on?')) set({ publish: v }) }} />
        {s.publish && <label style={lab}>Publish it, from 9 am<select value={s.publish_after} disabled={busy} onChange={e => set({ publish_after: Number(e.target.value) })} style={field}>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n === 1 ? 'the next day' : `${n} days later`}</option>)}</select></label>}
        {late && <p style={{ ...para, color: C.amber }}>That gives your staff {Math.max(0, d.next.notice_days)} {d.next.notice_days === 1 ? 'day' : 'days'} at most before the week starts. The awards Aria read ask for {d.award_notice_days} days to change someone&apos;s roster unless they agree. Pick an earlier day, or the week after next.</p>}
      </>}
    </section>
    <section style={card}><b style={head}>Jobs your sales don&apos;t show</b><p style={para}>Cleaning, deliveries, prep, stocktake, training. Set them once and every draft gives them people, on top of who the shop needs. They can start before you open or end after you close.</p>
      {s.works.map(w => <div key={w.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid ' + C.line }}><span style={{ fontSize: 15, minWidth: 0, overflowWrap: 'anywhere' }}><b>{w.name}</b><span style={{ display: 'block', fontSize: 14, color: C.muted }}>{daysWord(w.days)}, {w.from} to {w.to}, {w.people} {w.people === 1 ? 'person' : 'people'}{w.role ? `, one down for ${w.role}` : ''}</span></span><button type="button" disabled={busy} aria-label={`Take off ${w.name}`} style={btn()} onClick={() => void act({ action: 'work_off', id: w.id })}>Take off</button></div>)}
      <AddWork key={s.works.length} jobs={jobs} busy={busy} add={work => act({ action: 'work', work })} />
    </section>
    <section style={card}><b style={head}>Steady hours</b>
      <Switch on={s.same_days} disabled={busy} label="Start from last week" help="People keep the same days and times where the shop still needs them, they are free, and the rules allow it. Then the gaps are filled." flip={v => set({ same_days: v })} />
      <p style={{ ...para, marginTop: 10 }}>Contracted hours a week. Anyone with a number here is rostered up to it before others get more. Leave it empty if they have none.</p>
      {d.people.map(p => <Contract key={p.id + p.contract} name={p.name} hours={p.contract} onFile={p.on_file} busy={busy} save={h => act({ action: 'contract', staff_id: p.id, hours: h })} />)}
    </section>
    <section style={card}><b style={head}>What Aria noticed</b><p style={para}>Aria looks at its own drafts beside what you published. Something you have done in at least three weeks, and most of the time, shows here.</p>
      <Switch on={s.learn} disabled={busy} label="Use these in the next draft" help="Leave, availability, rest and your cover rules still come first." flip={v => set({ learn: v })} />
      {!d.noticed.length && <p style={para}>Nothing yet.</p>}
      {d.noticed.map(n => { const off = s.learn_off.includes(n.key); return <div key={n.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid ' + C.line }}><span style={{ fontSize: 15, color: off ? C.muted : C.text }}>{n.words}<span style={{ display: 'block', fontSize: 14, color: C.muted }}>{n.times} of {n.of} weeks{off ? '. Not used.' : s.learn ? '. Used.' : ''}</span></span><button type="button" disabled={busy} style={btn()} onClick={() => void act({ action: 'noticed', key: n.key, use: off })}>{off ? 'Use it' : 'Don’t use it'}</button></div> })}
    </section>
  </>
}
function Contract({ name, hours, onFile, busy, save }: { name: string; hours: number | null; onFile: number | null; busy: boolean; save: (h: number | null) => Promise<boolean> }) {
  const [v, setV] = useState(hours === null ? '' : String(hours)), n = Number(v), ok = v.trim() === '' || (n > 0 && n <= 38), same = (v.trim() === '' ? null : n) === hours
  return <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0' }}><label style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 15 }}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{name}{onFile !== null && hours === null && <span style={{ display: 'block', fontSize: 14, color: C.muted }}>{onFile} on their file, used unless you type another</span>}</span><input inputMode="decimal" value={v} aria-invalid={!ok} onChange={e => setV(e.target.value)} style={{ ...field, width: 84, marginTop: 0 }} /></label><button type="button" disabled={busy || !ok || same} style={{ ...btn(!same), opacity: ok && !same ? 1 : 0.5 }} onClick={() => void save(v.trim() === '' ? null : n)}>Save</button></div>
}
function AddWork({ jobs, busy, add }: { jobs: string[]; busy: boolean; add: (w: Record<string, unknown>) => Promise<boolean> }) {
  const [name, setName] = useState(''), [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]), [from, setFrom] = useState('15:00'), [to, setTo] = useState('16:00'), [people, setPeople] = useState(1), [role, setRole] = useState('')
  const bad = !name.trim() ? 'Give the job a name.' : !days.length ? 'Pick a day.' : to <= from ? 'The end has to be after the start.' : null
  return <div role="group" aria-label="Add a job" style={{ borderTop: '1px solid ' + C.line, paddingTop: 10, marginTop: 6 }}>
    <label style={lab}>Job<input value={name} maxLength={60} placeholder="Cleaning" onChange={e => setName(e.target.value)} style={field} /></label>
    <div role="group" aria-label="Days" style={row}>{DAYS.map(([n, w]) => <button key={n} type="button" aria-pressed={days.includes(n)} style={btn(days.includes(n))} onClick={() => setDays(x => x.includes(n) ? x.filter(y => y !== n) : [...x, n])}>{w}</button>)}</div>
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '0 10px' }}>
      <label style={lab}>From<select value={from} onChange={e => setFrom(e.target.value)} style={field}>{half(0, 23.5).map(t => <option key={t}>{t}</option>)}</select></label>
      <label style={lab}>To<select value={to} onChange={e => setTo(e.target.value)} style={field}>{half(0.5, 24).map(t => <option key={t}>{t}</option>)}</select></label>
      <label style={lab}>People<select value={people} onChange={e => setPeople(Number(e.target.value))} style={field}>{[1, 2, 3, 4, 5, 6].map(n => <option key={n}>{n}</option>)}</select></label>
      <label style={lab}>One of them down for<select value={role} onChange={e => setRole(e.target.value)} style={field}><option value="">Anyone</option>{jobs.map(j => <option key={j}>{j}</option>)}</select></label>
    </div>
    {bad && name && <p style={{ ...para, color: C.amber }}>{bad}</p>}
    <div style={row}><button type="button" disabled={busy || !!bad} style={{ ...btn(true), opacity: bad ? 0.5 : 1 }} onClick={() => void add({ name, days, from, to, people, role: role || null })}>Add job</button></div>
  </div>
}
