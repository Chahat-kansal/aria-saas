'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/**
 * TEAM-3 — hiring. Write a job, put the code in the window, read who applied. People are listed in the order they applied and
 * nothing here scores, ranks or turns anyone down: each step is a button the owner presses, and the reason stays on record.
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { formatAuDate } from '@/lib/date-au'
import { fillTemplate } from '@/lib/staff/onboarding'
import { availabilityWords, isClosed, KIND_WORDS, payWords, STAGE_WORDS, timeWords, type Application, type Gap, type HiringSettings, type Job, type JobKind } from '@/lib/staff/hiring'
import type { LookBack } from '@/lib/staff/hiring-store'
import { btn, C, card, field, lab, para, row, send, ShareLink, Switch, Tabs } from '@/components/staff/hr-ui'

type App = Omit<Application, 'file'> & { file: { kind: string } | null; link: string; fit: { fits: number; of: number }; applied_before: boolean }
interface Data { today: string; business: { id: string; name: string }; link: string; settings: HiringSettings; floors: Array<{ award: string; cents: number }>; gaps: Gap[]; gap_days: number; jobs: Job[]; applications: App[] }
const API = '/api/staff/hiring', money = (c: number) => '$' + (c / 100).toFixed(2), toCents = (s: string) => { const n = Math.round(Number(s) * 100); return n > 0 ? n : null }
const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
type Act = (b: Record<string, unknown>) => Promise<boolean>

export default function HiringPage() {
  const [d, setD] = useState<Data | null | 'failed'>(null), [tab, setTab] = useState('people'), [busy, setBusy] = useState(false), [edit, setEdit] = useState<Job | 'new' | null>(null)
  const read = useReader()
  const load = useCallback(async () => { try { setD(await read<Data>(API, { quiet: 'first' })) } catch { setD(p => (p && p !== 'failed' ? p : 'failed')) } }, [read])
  useOnDataChanged(() => void load())
  useEffect(() => { void load() }, [load])
  const act: Act = async body => { setBusy(true); const r = await send(API, 'POST', body); setBusy(false); if (r) await load(); return !!r }
  const put: Act = async body => { setBusy(true); const r = await send(API, 'PUT', body); setBusy(false); if (r) await load(); return !!r }
  const live = d && d !== 'failed' ? d.applications.filter(a => !isClosed(a.stage)) : [], closed = d && d !== 'failed' ? d.applications.filter(a => isClosed(a.stage)) : []
  return (
    <div style={{ padding: '20px 16px', maxWidth: 760, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      <Link href="/dashboard/staff" style={{ color: C.muted, fontSize: 14, display: 'inline-block', padding: '10px 0' }}>← Staff</Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '4px 0 10px' }}>Hiring</h1>
      <Tabs on={tab} pick={setTab} tabs={[['people', `Applications${live.length ? ` (${live.length})` : ''}`], ['jobs', 'Jobs'], ['settings', 'Settings']]} />
      {d === 'failed' && <p style={para}>This could not be loaded. Reload the page.</p>}
      {!d && <div aria-busy="true" style={{ height: 180, borderRadius: 12, background: C.card }} />}
      {d && d !== 'failed' && <>
        {!d.settings.on && <div style={card}><Switch on={false} disabled={busy} label="Switch hiring on" help="Until you do, nobody can see your jobs page or apply." flip={v => void put({ on: v })} /></div>}
        {tab === 'people' && <>
          {live.map(a => <AppCard key={a.id} a={a} d={d} busy={busy} act={act} reload={load} />)}
          {!live.length && <p style={para}>No applications waiting. Open a job, then share the link or put the code in your window.</p>}
          {closed.length > 0 && <details style={{ marginTop: 14 }}><summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Closed ({closed.length})</summary>{closed.map(a => <AppCard key={a.id} a={a} d={d} busy={busy} act={act} reload={load} />)}</details>}
        </>}
        {tab === 'jobs' && (edit ? <JobForm key={edit === 'new' ? 'new' : edit.id} job={edit === 'new' ? null : edit} d={d} busy={busy} save={async b => { if (await act(b)) setEdit(null) }} cancel={() => setEdit(null)} /> : <>
          <Gaps d={d} />
          <button type="button" style={{ ...btn(true), marginBottom: 12 }} onClick={() => setEdit('new')}>Write a job</button>
          {d.jobs.map(j => <section key={j.id} aria-label={j.title} style={card}><b style={{ fontSize: 16 }}>{j.title}</b><p style={para}>{[KIND_WORDS[j.kind], payWords(j), j.open ? 'Open' : 'Closed'].filter(Boolean).join(' · ')}</p><div style={row}><button type="button" style={btn()} onClick={() => setEdit(j)}>Edit</button><button type="button" disabled={busy} style={btn()} onClick={() => void act({ action: 'save_job', ...j, questions: j.questions.map(q => q.text), open: !j.open })}>{j.open ? 'Close this job' : 'Open it again'}</button></div></section>)}
          {d.settings.on && <section style={card}><b style={{ fontSize: 15.5 }}>Your jobs page</b><p style={{ ...para, overflowWrap: 'anywhere' }}>{d.link}</p><div style={row}><a style={btn(true)} href="/print/hiring" target="_blank" rel="noreferrer">Print the window poster</a><button type="button" style={btn()} onClick={() => void navigator.clipboard?.writeText(d.link)}>Copy link</button><a style={btn()} href={d.link} target="_blank" rel="noreferrer">See it</a></div></section>}
        </>)}
        {tab === 'settings' && <SettingsTab key={JSON.stringify(d.settings)} s={d.settings} busy={busy} put={put} />}
      </>}
    </div>
  )
}

function Gaps({ d }: { d: Data }) {
  return <p style={para}>{d.gaps.length ? <>You have <b style={{ color: C.text }}>{d.gaps.length} open {d.gaps.length === 1 ? 'shift' : 'shifts'}</b> with nobody on in the next {d.gap_days} days: {d.gaps.slice(0, 5).map(g => `${timeWords(g.start)}${g.role ? ` (${g.role})` : ''}`).join('; ')}{d.gaps.length > 5 ? ` and ${d.gaps.length - 5} more` : ''}.</> : `No open shifts on the roster in the next ${d.gap_days} days, so applicants’ times are shown without a match.`}</p>
}

function JobForm({ job, d, busy, save, cancel }: { job: Job | null; d: Data; busy: boolean; save: (b: Record<string, unknown>) => void; cancel: () => void }) {
  const [f, setF] = useState({ title: job?.title ?? '', kind: job?.kind ?? 'casual' as JobKind, about: job?.about ?? '', from: job?.pay_from_cents ? (job.pay_from_cents / 100).toFixed(2) : '', to: job?.pay_to_cents ? (job.pay_to_cents / 100).toFixed(2) : '', criteria: job?.criteria.join('\n') ?? '', questions: job?.questions.map(q => q.text).join('\n') ?? '', over_18: job?.over_18 ?? false })
  const [writing, setWriting] = useState(false), [wrote, setWrote] = useState('')
  const write = async () => {
    setWriting(true); const r = await send('/api/staff/hiring', 'POST', { action: 'draft_job', title: f.title, kind: f.kind, notes: f.about }) as { draft?: { about: string; criteria: string[]; questions: string[]; dropped: number } } | null; setWriting(false)
    if (!r?.draft) return
    const n = r.draft, own = (typed: string, made: string[]) => typed.trim() || made.join('\n')
    setF(v => ({ ...v, about: n.about, criteria: own(v.criteria, n.criteria), questions: own(v.questions, n.questions) })); setWrote(`Check every line before you save.${n.dropped ? ` ${n.dropped} ${n.dropped === 1 ? 'line was' : 'lines were'} left out because your notes did not say it.` : ''}`)
  }
  const set = (p: Partial<typeof f>) => setF(v => ({ ...v, ...p })), from = toCents(f.from), low = from ? d.floors.filter(x => from < x.cents) : [], lines = (s: string) => s.split('\n').map(x => x.trim()).filter(Boolean)
  return (
    <section aria-label="Job" style={card}>
      <label style={{ ...lab, marginTop: 0 }}>Job title<input value={f.title} maxLength={80} onChange={e => set({ title: e.target.value })} style={field} /></label>
      <label style={lab}>Kind of job<select value={f.kind} onChange={e => set({ kind: e.target.value as JobKind })} style={field}>{Object.entries(KIND_WORDS).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label>
      <label style={lab}>About the job: what they do, the days, what a shift is like<textarea value={f.about} rows={6} maxLength={3000} onChange={e => set({ about: e.target.value })} style={{ ...field, resize: 'vertical' }} /></label>
      {d.settings.ai_on && <><button type="button" disabled={busy || writing || f.title.trim().length < 2 || f.about.trim().length < 20} style={{ ...btn(), marginTop: 8, opacity: f.about.trim().length < 20 ? 0.55 : 1 }} onClick={() => void write()}>{writing ? 'Writing…' : 'Tidy my notes into an ad'}</button><p style={para}>{wrote || 'Jot the job down in the box above first. This rewrites it and fills the lists below for you to check. Nothing is saved until you press Save.'}</p></>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><label style={lab}>Pay from, $ an hour<input inputMode="decimal" value={f.from} onChange={e => set({ from: e.target.value })} style={field} /></label><label style={lab}>To (optional)<input inputMode="decimal" value={f.to} onChange={e => set({ to: e.target.value })} style={field} /></label></div>
      {low.length > 0 && <p style={{ ...para, color: C.amber }}>That is under the lowest adult rate: {low.map(x => `${money(x.cents)} in the ${x.award}`).join('; ')}. A job cannot be advertised below the award. Casual loading is on top.</p>}
      <label style={lab}>What you are looking for, one thing per line (up to 8)<textarea value={f.criteria} rows={4} placeholder={'Has made coffee in a busy cafe\nCan work Saturday mornings'} onChange={e => set({ criteria: e.target.value })} style={{ ...field, resize: 'vertical' }} /></label>
      <p style={para}>Applicants see this list. It is what you judge everyone on.</p>
      <label style={lab}>Questions to ask, one per line (up to 6)<textarea value={f.questions} rows={3} onChange={e => set({ questions: e.target.value })} style={{ ...field, resize: 'vertical' }} /></label>
      <p style={para}>Everyone is already asked for their contact details, when they can work and whether they are allowed to work in Australia. Aria stops a question about age, family, health, religion or background: the law protects applicants from being judged on those.</p>
      <Switch on={f.over_18} label="This job serves alcohol" help="Asks if they are 18 or over." flip={v => set({ over_18: v })} />
      <div style={row}><button type="button" disabled={busy || f.title.trim().length < 2} style={btn(true)} onClick={() => save({ action: 'save_job', ...(job ? { id: job.id } : {}), title: f.title, kind: f.kind, about: f.about, pay_from_cents: from, pay_to_cents: toCents(f.to), criteria: lines(f.criteria), questions: lines(f.questions), over_18: f.over_18, open: job?.open ?? true })}>{job ? 'Save' : 'Save and open this job'}</button><button type="button" style={btn()} onClick={cancel}>Cancel</button></div>
    </section>
  )
}

function AppCard({ a, d, busy, act, reload }: { a: App; d: Data; busy: boolean; act: Act; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false), [form, setForm] = useState(''), job = d.jobs.find(j => j.id === a.job_id), first = a.name.split(' ')[0]
  const waiting = a.stage === 'interview' ? (a.interview?.chosen ? timeWords(a.interview.chosen) : 'no time picked yet') : a.stage === 'trial' ? (a.trial?.answer ? `said ${a.trial.answer}` : 'no answer yet') : a.stage === 'offer' ? (a.offer?.answer ? `said ${a.offer.answer}` : 'no answer yet') : ''
  const share = a.stage === 'interview' || a.stage === 'trial' || a.stage === 'offer' ? a.stage : null
  const go = async (b: Record<string, unknown>) => { if (await act({ app_id: a.id, ...b })) setForm('') }
  return (
    <section aria-label={a.name} style={card}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ width: '100%', minHeight: 48, display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', background: 'none', border: 'none', padding: 0, color: C.text, fontFamily: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
        <span><b style={{ fontSize: 16 }}>{a.name}</b><span style={{ display: 'block', fontSize: 14, color: C.muted, lineHeight: 1.45 }}>{job?.title ?? 'A job since removed'} · {STAGE_WORDS[a.stage]}{waiting ? `, ${waiting}` : ''} · applied {when(a.at)}{d.gaps.length ? ` · free for ${a.fit.fits} of your ${a.fit.of} open shifts` : ''}</span></span><span aria-hidden style={{ fontSize: 18, color: C.muted }}>{open ? '−' : '+'}</span>
      </button>
      {open && <>
        <div style={row}><a style={btn()} href={`tel:${a.phone.replace(/\s/g, '')}`}>Call {a.phone}</a>{a.file && <a style={btn()} href={`${API}/file?id=${a.id}`} target="_blank" rel="noreferrer">Open résumé</a>}</div>
        <p style={para}>{a.email}{a.applied_before ? ' · has applied here before' : ''}</p>
        <p style={{ ...para, color: C.text }}>Can work: {availabilityWords(a.available)}.<br />Allowed to work in Australia: {a.work_ok ? 'says yes' : 'says not yet, or not sure'}.{a.over_18 !== null && <><br />18 or over: says {a.over_18 ? 'yes' : 'no'}.</>}</p>
        {a.about && <p style={{ ...para, color: C.text, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{a.about}</p>}
        {job?.questions.map(q => <p key={q.id} style={para}><b style={{ color: C.text }}>{q.text}</b><br />{a.answers[q.id] || 'Not answered'}</p>)}
        {d.settings.ai_on && job && job.criteria.length > 0 && <div style={{ borderTop: '1px solid ' + C.line, marginTop: 8, paddingTop: 8 }}>
          {a.summary ? <><b style={{ fontSize: 15 }}>What they wrote about your list</b>{a.summary.rows.map((r, i) => <p key={i} style={para}><b style={{ color: C.text }}>{r.criterion}</b><br />{r.quote ? <>{r.said} <i>“{r.quote}”</i></> : 'They did not mention it.'}</p>)}<p style={para}>Made by AI from the words above. The résumé is not included{a.summary.left_out ? ', and a sentence about something personal was left out' : ''}. It is not a score. Read the application before you decide.</p></>
            : <button type="button" disabled={busy} style={btn()} onClick={() => void go({ action: 'summarise' })}>Match their words to my list</button>}
        </div>}
        {a.trial && <p style={para}>Trial shift: {timeWords(a.trial.start)} to {a.trial.end.slice(11, 16)} at {money(a.trial.rate_cents)} an hour.{a.trial.seen && <><br />What you saw: {a.trial.seen}</>}</p>}
        {a.offer && <p style={para}>Offer: {a.offer.position}, {KIND_WORDS[a.offer.kind].toLowerCase()}, from {formatAuDate(a.offer.start_date)} at {money(a.offer.rate_cents)} an hour.</p>}
        {((a.stage === 'interview' && a.interview?.chosen) || (a.stage === 'trial' && a.trial?.answer === 'yes')) && <div style={row}><a style={btn()} href={`/api/owner/calendar?business_id=${d.business.id}&app=${encodeURIComponent(a.id)}`}>Add to my calendar</a></div>}
        {a.reason && <p style={para}>Your reason: {a.reason}{a.told ? '' : ' (their page does not tell them yet)'}</p>}
        {share && <ShareLink link={a.link} words={fillTemplate(d.settings.messages[share], { first_name: first, business: d.business.name, link: a.link }).text} mobile={a.phone} email={a.email} subject={`Your application at ${d.business.name}`} />}
        {(a.stage === 'trial' || (a.stage === 'offer' && a.offer?.answer === 'yes')) && !a.staff_member_id && <AddToTeam a={a} job={job} busy={busy} reload={reload} />}
        {a.staff_member_id && <p style={para}>{first} is on your team. <Link href="/dashboard/staff/onboarding" style={{ color: C.text, fontWeight: 600, padding: '12px 0', display: 'inline-block' }}>Start their paperwork</Link></p>}
        {a.staff_member_id && <LookBackPanel id={a.id} first={first} />}

        {!isClosed(a.stage) && <div style={{ ...row, borderTop: '1px solid ' + C.line, paddingTop: 10 }}>
          {a.stage === 'new' && <button type="button" disabled={busy} style={btn(true)} onClick={() => void go({ action: 'shortlist' })}>Shortlist</button>}
          <button type="button" style={btn(form === 'interview')} onClick={() => setForm(form === 'interview' ? '' : 'interview')}>Interview</button><button type="button" style={btn(form === 'trial')} onClick={() => setForm(form === 'trial' ? '' : 'trial')}>Paid trial</button><button type="button" style={btn(form === 'offer')} onClick={() => setForm(form === 'offer' ? '' : 'offer')}>Offer the job</button>
          <button type="button" style={btn(form === 'note')} onClick={() => setForm(form === 'note' ? '' : 'note')}>{a.stage === 'trial' ? 'What I saw' : 'Note'}</button><button type="button" style={btn(form === 'no')} onClick={() => setForm(form === 'no' ? '' : 'no')}>Not going ahead</button>
        </div>}
        {a.stage === 'not_going_ahead' && <div style={row}><button type="button" disabled={busy} style={btn()} onClick={() => void go({ action: 'back_to_new' })}>Move back to new</button></div>}
        {form && <StepForm kind={form} a={a} job={job} d={d} busy={busy} go={go} />}
        {a.notes.map(n => <p key={n.at} style={para}>{when(n.at)}: {n.text}</p>)}
        <details><summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontSize: 14, color: C.muted, cursor: 'pointer' }}>What happened, and when</summary>{a.history.map((h, i) => <p key={i} style={para}>{when(h.at)}: {h.by === 'owner' ? 'you' : first}: {h.what.toLowerCase()}</p>)}</details>
      </>}
    </section>
  )
}

/** M169 — read when it is asked for, and only for somebody already on the team. */
function LookBackPanel({ id, first }: { id: string; first: string }) {
  const [d, setD] = useState<LookBack | null>(null), [state, setState] = useState<'' | 'busy' | 'failed'>(''), read = useReader()
  const open = async () => { setState('busy'); try { setD((await read<{ look: LookBack }>(`${API}/look-back?id=${encodeURIComponent(id)}`, { fresh: true })).look); setState('') } catch { setState('failed') } }
  if (!d) return <div style={row}><button type="button" style={btn()} disabled={state === 'busy'} onClick={() => void open()}>{state === 'busy' ? 'Reading…' : 'Look back on this hire'}</button>{state === 'failed' && <p style={para}>This could not be loaded. Try again.</p>}</div>
  const s = d.shifts, n = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`, line = (label: string, v: string) => <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '8px 0', borderTop: '1px solid ' + C.line, fontSize: 15 }}><span style={{ color: C.muted }}>{label}</span><span style={{ textAlign: 'right' }}>{v}</span></div>
  return <section data-look-back aria-label={`Looking back on ${first}`} style={{ borderTop: '1px solid ' + C.line, marginTop: 12, paddingTop: 12 }}>
    <b style={{ fontSize: 15.5 }}>What you wrote when you hired {first}</b>
    {d.wrote.length ? d.wrote.map((w, i) => <p key={i} style={{ ...para, color: C.text, overflowWrap: 'anywhere' }}>{w.text}<span style={{ display: 'block', color: C.muted }}>{w.what}{w.at ? `, ${when(w.at)}` : ''}</span></p>) : <p style={para}>You did not write a note or what you saw at a trial.</p>}
    <b style={{ display: 'block', fontSize: 15.5, margin: '14px 0 8px' }}>{s ? `What happened, ${formatAuDate(s.from)} to ${formatAuDate(s.to)}` : 'What happened'}</b>
    {!s && <p style={para}>No start date is on record yet, or it has not come.</p>}
    {s && <>{line('Rostered', n(s.rostered, 'shift', 'shifts'))}{line('Worked', s.worked === null ? 'Unknown, nobody clocked on' : n(s.worked, 'shift', 'shifts'))}{line('Late by more than 5 minutes', s.late === null ? 'Unknown' : n(s.late, 'time', 'times'))}{line('No clock-in', s.no_clock === null ? 'Unknown' : n(s.no_clock, 'shift', 'shifts'))}{line('Hours on the clock', s.clock_ins ? String(s.hours) : 'None')}</>}
    {line('Still on your team', d.still_here ? 'Yes' : d.ended ? `No, finished ${formatAuDate(d.ended)}` : 'No')}
    <p style={para}>{s ? 'Up to their first 13 weeks. “No clock-in” means just that: they may have worked and forgotten, or been away for a good reason. ' : ''}These are facts for you to read, not a score. They are not used for anyone who is applying.</p>
  </section>
}

function StepForm({ kind, a, job, d, busy, go }: { kind: string; a: App; job?: Job; d: Data; busy: boolean; go: (b: Record<string, unknown>) => Promise<void> }) {
  const [t, setT] = useState(['', '', '']), [place, setPlace] = useState(''), [start, setStart] = useState(''), [end, setEnd] = useState(''), [rate, setRate] = useState(job?.pay_from_cents ? (job.pay_from_cents / 100).toFixed(2) : ''), [text, setText] = useState(''), [tell, setTell] = useState(true), [o, setO] = useState({ position: job?.title ?? '', kind: job?.kind ?? 'casual' as JobKind, start_date: '' })
  const cents = toCents(rate), low = cents ? d.floors.filter(x => cents < x.cents) : []
  const rateBox = <><label style={lab}>Base rate, $ an hour<input inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)} style={field} /></label>{low.length > 0 && <p style={{ ...para, color: C.amber }}>Under the lowest adult rate: {low.map(x => `${money(x.cents)} in the ${x.award}`).join('; ')}. A junior rate may apply once you know their age.</p>}</>
  const where = <label style={lab}>Where, and who to ask for<input value={place} maxLength={200} onChange={e => setPlace(e.target.value)} style={field} /></label>
  const words = (label: string) => <label style={lab}>{label}<textarea value={text} rows={4} maxLength={1000} onChange={e => setText(e.target.value)} style={{ ...field, resize: 'vertical' }} /></label>
  const btnSave = (label: string, off: boolean, body: Record<string, unknown>) => <button type="button" disabled={busy || off} style={{ ...btn(true), marginTop: 10, opacity: off ? 0.55 : 1 }} onClick={() => void go(body)}>{label}</button>
  if (kind === 'interview') return <div><p style={para}>Give up to three times. They pick one on their page; each time can be picked once.</p>{t.map((v, i) => <label key={i} style={lab}>Time {i + 1}<input type="datetime-local" value={v} onChange={e => setT(x => x.map((y, k) => (k === i ? e.target.value : y)))} style={field} /></label>)}{where}{btnSave('Offer these times', !t.some(Boolean) || place.trim().length < 2, { action: 'interview', times: t.filter(Boolean), place })}</div>
  if (kind === 'trial') return <div><p style={para}>A trial shift where someone does real work has to be paid, at least the award rate. To pay them, add them to your team first and have them do their paperwork.</p><label style={lab}>Starts<input type="datetime-local" value={start} onChange={e => setStart(e.target.value)} style={field} /></label><label style={lab}>Finishes<input type="datetime-local" value={end} onChange={e => setEnd(e.target.value)} style={field} /></label>{rateBox}{where}{btnSave('Offer the trial shift', !start || !end || !cents || place.trim().length < 2, { action: 'trial', start, end, rate_cents: cents, place })}</div>
  if (kind === 'offer') return <div><label style={lab}>Job title<input value={o.position} maxLength={80} onChange={e => setO(v => ({ ...v, position: e.target.value }))} style={field} /></label><label style={lab}>Kind of job<select value={o.kind} onChange={e => setO(v => ({ ...v, kind: e.target.value as JobKind }))} style={field}>{Object.entries(KIND_WORDS).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></label><label style={lab}>First day<input type="date" value={o.start_date} min={d.today} onChange={e => setO(v => ({ ...v, start_date: e.target.value }))} style={field} /></label>{rateBox}{words('Anything else they should know (optional)')}{btnSave('Make this offer', !o.start_date || !cents || o.position.trim().length < 2, { action: 'offer', ...o, rate_cents: cents, words: text })}</div>
  if (kind === 'no') return <div>{words('Why, in terms of the job. Only you see this')}<label style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 44, fontSize: 15, cursor: 'pointer' }}><input type="checkbox" checked={tell} onChange={e => setTell(e.target.checked)} style={{ width: 22, height: 22, accentColor: '#2D5240' }} />Their page tells them, with a thank you</label>{btnSave('Not going ahead', text.trim().length < 5, { action: 'not_going_ahead', reason: text, tell })}</div>
  return <div>{words(a.stage === 'trial' ? `How they went, against your list${job?.criteria.length ? `: ${job.criteria.join('; ')}` : ''}` : 'Note, only you see it')}{btnSave('Save', text.trim().length < 2, a.stage === 'trial' ? { action: 'trial_seen', text } : { action: 'note', text })}</div>
}

/** One tap from "yes" to a staff record with the agreed job, date and rate on it. Paperwork is started from New starters. */
function AddToTeam({ a, job, busy, reload }: { a: App; job?: Job; busy: boolean; reload: () => Promise<void> }) {
  const [on, setOn] = useState(false), names = a.name.trim().split(/\s+/), o = a.offer
  const go = async () => {
    setOn(true)
    const r = await send('/api/staff/members', 'POST', { first_name: names[0], last_name: names.slice(1).join(' ') || '-', position: o?.position ?? job?.title ?? 'Trial', employment_type: o?.kind ?? 'casual', mobile: a.phone, personal_email: a.email, start_date: o?.start_date ?? a.trial?.start.slice(0, 10) ?? null, pay_rate_cents: o?.rate_cents ?? a.trial?.rate_cents ?? null })
    const id = (r?.member as { id?: string } | undefined)?.id
    if (id) await send(API, 'POST', { action: 'added', app_id: a.id, staff_member_id: id })
    await reload(); setOn(false)
  }
  return <div style={{ borderTop: '1px solid ' + C.line, marginTop: 10, paddingTop: 6 }}><p style={para}>{o ? `${names[0]} said yes.` : 'Add them before the trial shift so their hours can be paid. It adds them as a casual.'}</p><button type="button" disabled={busy || on} style={btn(true)} onClick={() => void go()}>{on ? 'Adding…' : 'Add to my team'}</button></div>
}

function SettingsTab({ s, busy, put }: { s: HiringSettings; busy: boolean; put: Act }) {
  const [m, setM] = useState(s.messages), dirty = JSON.stringify(m) !== JSON.stringify(s.messages)
  return <>
    <div style={card}><Switch on={s.on} disabled={busy} label="Hiring is on" help="Shows your jobs page. Off hides it and stops new applications; the ones you have stay." flip={v => void put({ on: v })} /></div>
    <div style={card}><Switch on={s.ai_on} disabled={busy} label="AI can match an applicant’s words to my list" help="Off until you want it. It runs only when you press the button, points to what they wrote about each thing you asked for, and never scores, ranks or decides. Their name and contact details are not sent, and applicants are told it may be used." flip={v => void put({ ai_on: v })} /></div>
    <p style={para}>The words that go with each link. You send them from your own phone or email; Aria sends nothing.</p>
    {(['interview', 'trial', 'offer'] as const).map(k => <label key={k} style={lab}>{STAGE_WORDS[k]}<textarea value={m[k]} rows={4} maxLength={600} onChange={e => setM(v => ({ ...v, [k]: e.target.value }))} style={{ ...field, resize: 'vertical' }} /></label>)}
    <button type="button" disabled={busy || !dirty} style={{ ...btn(true), marginTop: 12, opacity: dirty ? 1 : 0.55 }} onClick={() => void put({ messages: m })}>Save the words</button>
  </>
}
