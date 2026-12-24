'use client'
import { useOnDataChanged, useRead, useReader } from '@/lib/query/use-read'
/** TEAM-3 — people: what is coming up, a private file on each person, who reports to whom, and leaving done properly. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { formatAuDate } from '@/lib/date-au'
import TeamList from '@/components/staff/TeamList'
import Logins from '@/components/staff/Logins'
import type { DueDate, Leaving, OrgNode, PeopleSettings, PersonFile } from '@/lib/staff/people'
import { btn, C, card, field, lab, para, row, send, Tabs } from '@/components/staff/hr-ui'

interface P { id: string; name: string; first: string; position: string | null; start_date: string | null; paused: boolean; reports_to: string | null; thanks: number | null; file: PersonFile }
interface Data { today: string; settings: PeopleSettings; due: DueDate[]; people: P[]; org: OrgNode[]; left: Array<{ id: string; name: string; leaving: Leaving }>; how_ended: string[] }
type Act = (b: Record<string, unknown>) => Promise<boolean>
const tick: React.CSSProperties = { width: 22, height: 22, accentColor: '#2D5240', flexShrink: 0 }, line: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 15, cursor: 'pointer' }
const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })

export default function PeoplePage() {
  const [d, setD] = useState<Data | null | 'failed'>(null), [tab, setTab] = useState('team'), [busy, setBusy] = useState(false)
  const read = useReader()
  const load = useCallback(async () => { try { setD(await read<Data>('/api/staff/people', { quiet: 'first' })) } catch { setD(p => (p && p !== 'failed' ? p : 'failed')) } }, [read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  useEffect(() => { if (new URLSearchParams(window.location.search).get('tab') === 'logins') setTab('logins') }, [])
  const act: Act = async body => { setBusy(true); const r = await send('/api/staff/people', 'POST', body); setBusy(false); if (r) await load(); return !!r }
  return (
    <div style={{ padding: '20px 16px', maxWidth: tab === 'team' ? 1100 : 760, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      <Link href="/dashboard/staff" style={{ color: C.muted, fontSize: 14, display: 'inline-block', padding: '12px 0', minHeight: 44 }}>← Staff</Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '4px 0 10px' }}>People</h1>
      <Tabs on={tab} pick={setTab} tabs={[['team', 'Everyone'], ['logins', 'Logins'], ['people', 'Private files'], ['due', 'Coming up'], ['org', 'Who reports to whom'], ['set', 'Settings']]} />
      {tab === 'team' && <TeamList />}
      {tab === 'logins' && <Logins />}
      {tab !== 'team' && tab !== 'logins' && d === 'failed' && <p style={para}>This could not be loaded. Reload the page.</p>}
      {tab !== 'team' && tab !== 'logins' && !d && <div aria-busy="true" style={{ height: 180, borderRadius: 12, background: C.card }} />}
      {d && d !== 'failed' && <>
        {tab === 'people' && <>{d.people.map(p => <PersonCard key={p.id} p={p} d={d} busy={busy} act={act} />)}{!d.people.length && <p style={para}>Add a staff member first.</p>}
          {d.left.length > 0 && <details><summary style={{ ...line, fontWeight: 600 }}>People who left ({d.left.length})</summary>{d.left.map(x => <p key={x.id} style={para}><b style={{ color: C.text }}>{x.name}</b>: last day {formatAuDate(x.leaving.last_day)}. {x.leaving.how}. Ended by {x.leaving.ended_by}.</p>)}</details>}</>}
        {tab === 'due' && <>{d.due.map((x, i) => <div key={i} style={{ ...card, padding: '12px 14px' }}><b style={{ fontSize: 15 }}>{x.name}</b><p style={{ ...para, margin: '3px 0 0', color: x.on < d.today ? C.amber : C.muted }}>{x.words}, {formatAuDate(x.on)}{x.on < d.today ? ' (already past)' : ''}</p></div>)}{!d.due.length && <p style={para}>Nothing in the next 60 days.</p>}<p style={para}>Certificates that run out are listed under Needs you on the Staff page. Casual statement dates are under New starters.</p></>}
        {tab === 'org' && <Org d={d} busy={busy} act={act} />}
        {tab === 'set' && <Settings key={JSON.stringify(d.settings)} s={d.settings} busy={busy} act={act} />}
      </>}
    </div>
  )
}

function PersonCard({ p, d, busy, act }: { p: P; d: Data; busy: boolean; act: Act }) {
  const [open, setOpen] = useState(false), [form, setForm] = useState(''), f = p.file, due = d.due.filter(x => x.staff_id === p.id), last = [...f.checkins].sort((a, b) => b.on.localeCompare(a.on))[0]
  const go = async (b: Record<string, unknown>) => { const ok = await act({ staff_member_id: p.id, ...b }); if (ok) setForm(''); return ok }
  const pick = (id: string, label: string) => <button key={id} type="button" aria-expanded={form === id} style={btn(form === id)} onClick={() => setForm(form === id ? '' : id)}>{label}</button>
  return (
    <section aria-label={p.name} style={card}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ width: '100%', minHeight: 48, display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', background: 'none', border: 'none', padding: 0, color: C.text, fontFamily: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
        <span><b style={{ fontSize: 16 }}>{p.name}</b><span style={{ display: 'block', fontSize: 14, color: C.muted, lineHeight: 1.45 }}>{p.position || 'No job title'} · {last ? `last check-in ${formatAuDate(last.on)}` : 'no check-in yet'}{p.thanks ? ` · thanked ${p.thanks} ${p.thanks === 1 ? 'time' : 'times'} this month` : ''}{f.leaving ? ` · leaving ${formatAuDate(f.leaving.last_day)}` : ''}</span></span><span aria-hidden style={{ fontSize: 18, color: C.muted }}>{open ? '−' : '+'}</span>
      </button>
      {open && <>
        {due.slice(0, 4).map((x, i) => <p key={i} style={{ ...para, color: x.on < d.today ? C.amber : C.muted }}>{formatAuDate(x.on)}: {x.words}</p>)}
        <div style={row}>{pick('note', 'Private note')}{pick('checkin', 'Check-in')}{pick('goal', 'Goal')}{pick('date', 'Date to remember')}{pick('probation', 'Probation')}{!p.paused && !f.leaving && pick('pause', 'Pause')}{!f.leaving && pick('leaving', 'They are leaving')}</div>
        {p.paused && <div><p style={{ ...para, color: C.amber }}>Paused: not rostered, not offered shifts, and their staff app is closed. Their record stays.</p><button type="button" disabled={busy} style={btn(true)} onClick={() => void go({ action: 'unpause' })}>They are back</button></div>}
        <Record id={p.id} />
        {form && <Forms kind={form} p={p} d={d} busy={busy} go={go} />}
        {f.leaving && <LeavingBox p={p} l={f.leaving} busy={busy} go={go} />}
        {f.goals.length > 0 && <><b style={{ fontSize: 15, display: 'block', marginTop: 14 }}>Goals</b>{f.goals.map(g => <label key={g.id} style={line}><input type="checkbox" checked={!!g.done_on} disabled={busy} onChange={e => void go({ action: 'goal_done', id: g.id, done: e.target.checked })} style={tick} /><span>{g.text}<span style={{ display: 'block', fontSize: 14, color: C.muted }}>{g.done_on ? `Done ${formatAuDate(g.done_on)}` : g.by ? `By ${formatAuDate(g.by)}` : 'No date'} · {g.shared ? 'shared with them' : 'only you see this'}</span></span></label>)}</>}
        {f.dates.filter(x => !x.done).map(x => <label key={x.id} style={line}><input type="checkbox" disabled={busy} onChange={() => void go({ action: 'date_done', id: x.id })} style={tick} />{x.what}, {formatAuDate(x.on)}</label>)}
        {[...f.checkins].sort((a, b) => b.on.localeCompare(a.on)).map(c => <div key={c.id} style={{ borderTop: '1px solid ' + C.line, marginTop: 10, paddingTop: 8 }}><b style={{ fontSize: 15 }}>{c.kind === 'review' ? 'Review' : 'Check-in'}, {formatAuDate(c.on)}</b>{c.went_well && <p style={para}><b style={{ color: C.text }}>Going well:</b> {c.went_well}</p>}{c.work_on && <p style={para}><b style={{ color: C.text }}>To work on:</b> {c.work_on}</p>}{c.reply && <p style={para}><b style={{ color: C.text }}>{p.first} says:</b> {c.reply}</p>}{c.shared_at ? <p style={para}>Shared with {p.first}</p> : <button type="button" disabled={busy} style={btn()} onClick={() => void go({ action: 'share_checkin', id: c.id })}>Share with {p.first}</button>}</div>)}
        {f.notes.length > 0 && <><b style={{ fontSize: 15, display: 'block', marginTop: 14 }}>Your private notes</b>{[...f.notes].reverse().map(n => <p key={n.id} style={{ ...para, whiteSpace: 'pre-wrap' }}><b style={{ color: C.text }}>{day(n.at)}</b><br />{n.text}</p>)}</>}
      </>}
    </section>
  )
}

function Forms({ kind, p, d, busy, go }: { kind: string; p: P; d: Data; busy: boolean; go: Act }) {
  const [t, setT] = useState(''), [u, setU] = useState(''), [on, setOn] = useState(kind === 'checkin' ? d.today : ''), [next, setNext] = useState(''), [review, setReview] = useState(false), [share, setShare] = useState(false), [how, setHow] = useState(''), [by, setBy] = useState('')
  const area = (label: string, v: string, set: (s: string) => void, max = 1500) => <label style={lab}>{label}<textarea value={v} rows={3} maxLength={max} onChange={e => set(e.target.value)} style={{ ...field, resize: 'vertical' }} /></label>
  const date = (label: string, v: string, set: (s: string) => void, x: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label style={lab}>{label}<input type="date" value={v} {...x} onChange={e => set(e.target.value)} style={{ ...field, maxWidth: 200 }} /></label>
  const save = (label: string, off: boolean, b: Record<string, unknown>) => <button type="button" disabled={busy || off} style={{ ...btn(true), marginTop: 10, opacity: off ? 0.55 : 1 }} onClick={() => void go(b)}>{label}</button>
  const shareBox = <label style={line}><input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} style={tick} />Share it with {p.first} in the staff app</label>
  const pr = p.file.probation
  if (kind === 'note') return <div>{area('Only you can read this. Say what happened, not how they are', t, setT)}<p style={para}>If this ever goes to a dispute, a note may have to be shown. Do not write about health.</p>{save('Keep this note', !t.trim(), { action: 'note', text: t })}</div>
  if (kind === 'checkin') return <div>{date('Date you talked', on, setOn, { max: d.today })}{area('What is going well', t, setT)}{area('What to work on', u, setU)}{date('Next check-in (optional)', next, setNext, { min: d.today })}<label style={line}><input type="checkbox" checked={review} onChange={e => setReview(e.target.checked)} style={tick} />This was a full review</label>{shareBox}{save('Save', !on || (!t.trim() && !u.trim()), { action: 'checkin', on, kind: review ? 'review' : 'checkin', went_well: t, work_on: u, next_on: next || null, share })}</div>
  if (kind === 'goal') return <div>{area('What they are aiming for', t, setT, 300)}{date('By when (optional)', on, setOn)}{shareBox}{save('Save goal', t.trim().length < 2, { action: 'goal', text: t, by: on || null, share })}</div>
  if (kind === 'date') return <div><label style={lab}>What<input value={t} maxLength={120} placeholder="Barista course finishes" onChange={e => setT(e.target.value)} style={field} /></label>{date('When', on, setOn)}{save('Remember this', t.trim().length < 2 || !on, { action: 'date', what: t, on })}</div>
  if (kind === 'pause') return <div><p style={para}>For someone who is away for a season or a term. They stop being rostered and their staff app closes until you bring them back. Shifts already on the roster stay there until you change them.</p>{date('Back on (optional, you get a reminder)', on, setOn, { min: d.today })}{save('Pause', false, { action: 'pause', back_on: on || null })}</div>
  if (kind === 'probation') return <div>{pr && <p style={para}>{pr.outcome === 'staying' ? `Passed. It ended ${formatAuDate(pr.ends)}.` : `Ends ${formatAuDate(pr.ends)}.`}</p>}{pr && !pr.outcome && <div style={row}><button type="button" disabled={busy} style={btn(true)} onClick={() => void go({ action: 'probation_outcome', staying: true, ends: null })}>They are staying</button></div>}{date(pr && !pr.outcome ? 'Or make it longer, to' : 'Probation ends', on, setOn)}{pr && !pr.outcome ? save('Make it longer', !on, { action: 'probation_outcome', staying: false, ends: on }) : save('Save', !on, { action: 'probation', ends: on })}<p style={para}>Probation is what their contract says. It is separate from unfair dismissal, which someone can claim after 6 months, or 12 in a business with fewer than 15 employees.</p></div>
  return <div>{date('Last day', on, setOn)}<label style={lab}>How it ended<select value={how} onChange={e => setHow(e.target.value)} style={field}><option value="">Choose</option>{d.how_ended.map(h => <option key={h}>{h}</option>)}</select></label><label style={lab}>Who ended it (their name)<input value={by} maxLength={80} onChange={e => setBy(e.target.value)} style={field} /></label><p style={para}>Employment records have to say how the job ended and who ended it.</p>{save('Start their leaving list', !on || !how || by.trim().length < 2, { action: 'leaving', last_day: on, how, ended_by: by })}</div>
}

/** Read when a card is opened. A count of what the clock and the published roster say, with no score. */
function Record({ id }: { id: string }) {
  const r = useRead<{ words: string }>('/api/staff/people/record?id=' + id, { what: 'the last 8 weeks', quiet: true }).data
  return r ? <p style={para}><b style={{ color: C.text }}>Last 8 weeks:</b> {r.words}</p> : null
}

function LeavingBox({ p, l, busy, go }: { p: P; l: Leaving; busy: boolean; go: Act }) {
  const [sure, setSure] = useState(false), left = l.list.filter(x => !x.done_on).length
  return <div style={{ borderTop: '1px solid ' + C.line, marginTop: 12, paddingTop: 10 }}>
    <b style={{ fontSize: 15 }}>Leaving: last day {formatAuDate(l.last_day)}</b><p style={para}>{l.how}. Ended by {l.ended_by}.</p>
    {l.list.map((x, i) => <label key={i} style={line}><input type="checkbox" checked={!!x.done_on} disabled={busy} onChange={e => void go({ action: 'leaving_tick', index: i, done: e.target.checked })} style={tick} />{x.text}</label>)}
    <p style={para}><Link href={`/dashboard/staff/${p.id}`} style={{ color: C.text, fontWeight: 600, padding: '12px 0', display: 'inline-block' }}>See their final pay</Link></p>
    {sure ? <><p style={{ ...para, color: C.amber }}>{left ? `${left} ${left === 1 ? 'thing is' : 'things are'} not ticked. ` : ''}{p.first} comes off the team list and their staff login stops, so they can no longer open their pay slips. Give them copies first. Their records are kept.</p><div style={row}><button type="button" disabled={busy} style={btn(true)} onClick={() => void go({ action: 'leaving_finish' })}>Yes, they have left</button><button type="button" style={btn()} onClick={() => setSure(false)}>Not yet</button></div></>
      : <div style={row}><button type="button" style={btn(true)} onClick={() => setSure(true)}>They have left</button><button type="button" disabled={busy} style={btn()} onClick={() => void go({ action: 'leaving_cancel' })}>They are staying after all</button></div>}
  </div>
}

function Org({ d, busy, act }: { d: Data; busy: boolean; act: Act }) {
  const node = (n: OrgNode, depth: number): React.ReactNode => <li key={n.id} style={{ listStyle: 'none' }}><div style={{ ...card, marginBottom: 8, marginLeft: Math.min(depth, 4) * 16, padding: '10px 12px' }}><b style={{ fontSize: 15 }}>{n.name}</b><span style={{ display: 'block', fontSize: 14, color: C.muted }}>{[n.position, n.outlets.length ? n.outlets.join(', ') : null].filter(Boolean).join(' · ') || 'No job title'}</span><label style={lab}>Reports to<select value={d.people.find(p => p.id === n.id)?.reports_to ?? ''} disabled={busy} onChange={e => void act({ action: 'reports_to', staff_member_id: n.id, boss: e.target.value || null })} style={field}><option value="">You, the owner</option>{d.people.filter(p => p.id !== n.id).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div>{n.reports.length > 0 && <ul style={{ margin: 0, padding: 0 }}>{n.reports.map(r => node(r, depth + 1))}</ul>}</li>
  return <><p style={para}>This is only a picture of who looks after whom. It gives nobody permission to do anything: that is under Permissions.</p><ul style={{ margin: 0, padding: 0 }}>{d.org.map(n => node(n, 0))}</ul></>
}
function Settings({ s, busy, act }: { s: PeopleSettings; busy: boolean; act: Act }) {
  const [weeks, setWeeks] = useState(s.checkin_weeks ? String(s.checkin_weeks) : ''), [list, setList] = useState(s.exit_list.join('\n'))
  return <><label style={{ ...lab, marginTop: 0 }}>Remind me to check in with everyone every<select value={weeks} onChange={e => setWeeks(e.target.value)} style={{ ...field, maxWidth: 240 }}><option value="">No reminder</option>{[2, 4, 6, 8, 12, 26].map(w => <option key={w} value={w}>{w} weeks</option>)}</select></label>
    <label style={lab}>Leaving list, one thing per line<textarea value={list} rows={7} onChange={e => setList(e.target.value)} style={{ ...field, resize: 'vertical' }} /></label>
    <button type="button" disabled={busy} style={{ ...btn(true), marginTop: 12 }} onClick={() => void act({ action: 'settings', checkin_weeks: weeks ? Number(weeks) : null, exit_list: list.split('\n').map(x => x.trim()).filter(Boolean) })}>Save</button></>
}
