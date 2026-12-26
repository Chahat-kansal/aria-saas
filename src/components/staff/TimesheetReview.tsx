'use client'
import { useReader } from '@/lib/query/use-read'
/** TEAM-1 — the week's timesheets, problems first. Clean ones are approved together; the rest say in words what is wrong. */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import type { Checked } from '@/lib/staff/timesheet-check'
import { AskAboutHours } from '@/components/staff-app/HoursQuestions'
import { amountWords, dayWords, exceptionRows, matchesName, sortRows, type Absent, type Flag, type SortKey } from '@/lib/staff/timesheet-exceptions'

interface Review { week_start: string; roster_published: boolean; sheets: Checked[]; /** TEAM-7 — rostered, finished, never clocked in. */ absent?: Absent[]; /** Job 9 — the pay period this week is in. */ period?: { from: string; to: string; state: 'open' | 'closed'; closed_at: string | null; can_close: boolean }; clean: string[]; look: string[]; running: number; ahead?: Array<{ staff_member_id: string; text: string }>; rules?: { auto_approve: boolean; tolerance_min: number; can_change: boolean } }
const C = { card: 'var(--bg-surface, #16211b)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,.1))', deep: 'var(--team-accent, #2D5240)', amber: 'var(--team-warn, #F2C078)', green: 'var(--team-ok, #9AD0B2)' }
const btn = (main: boolean): CSSProperties => ({ minHeight: 44, padding: '0 14px', borderRadius: 10, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', background: main ? C.deep : 'transparent', color: main ? 'var(--team-on-accent, #fff)' : C.text, border: main ? '1px solid ' + C.deep : '1px solid var(--divider, rgba(232,237,231,.24))' })
const day = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const field: CSSProperties = { minHeight: 44, borderRadius: 10, border: '1px solid var(--divider, rgba(232,237,231,.2))', background: 'var(--team-field, transparent)', color: C.text, padding: '6px 10px', fontSize: 16, fontFamily: 'inherit', minWidth: 0, width: '100%', boxSizing: 'border-box' }

export function TimesheetReview({ weekStart, stamp, onChanged }: { weekStart: string; stamp: number; onChanged: () => void }) {
  const [d, setD] = useState<Review | null>(null), [failed, setFailed] = useState(false), [busy, setBusy] = useState(''), [said, setSaid] = useState(''), [fix, setFix] = useState<string | null>(null), [q, setQ] = useState(''), [sort, setSort] = useState<{ key: SortKey; dir: 'up' | 'down' }>({ key: 'name', dir: 'up' })
  const want = useRef(weekStart); want.current = weekStart
  const read = useReader()
  const load = useCallback(async () => {
    // A slow answer for a week the owner has already left must not be drawn, or approved, as this one.
    try { const j = await read<Review>(`/api/staff/timesheets/review?week_start=${weekStart}`, { quiet: true }); if (want.current === weekStart) { setD(j); setFailed(false) } } catch { if (want.current === weekStart) setFailed(true) }
  }, [weekStart, read])
  useEffect(() => { setD(null) }, [weekStart])
  useEffect(() => { void load() }, [load, stamp])
  // TEAM-8 — what a person sends from their phone is here within a minute, without a reload. Not while a time is being typed.
  const still = useRef(false); still.current = !fix && !busy
  useEffect(() => { const t = setInterval(() => { if (still.current && document.visibilityState === 'visible') void load() }, 45_000); return () => clearInterval(t) }, [load])
  if (failed) return <section style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: 16, marginBottom: 16, color: C.text, fontSize: 14.5 }}>The timesheet check could not run. <button type="button" style={btn(false)} onClick={() => void load()}>Try again</button></section>
  if (!d || (!d.sheets.length && !(d.absent ?? []).length)) return null
  const look = d.look.map(id => d.sheets.find(s => s.id === id)!).filter(Boolean), clean = d.clean.map(id => d.sheets.find(s => s.id === id)!)
  const total = clean.reduce((t, s) => t + (s.pay_cents ?? 0), 0)
  // TEAM-7 (bar 21) — one row per person, each with every flag of the week in words with its amount (timesheet-exceptions.ts).
  const people = exceptionRows(look, d.absent ?? []), shown = sortRows(people.filter(r => matchesName(r.name, q)), sort.key, sort.dir)
  const flagCount = people.reduce((n, r) => n + r.flags.length + r.notes.length, 0)
  const card = (staffId: string) => `/dashboard/staff/timecard?staff=${staffId}&week=${weekStart}`
  const flagLine = (f: Flag, key: string) => (
    <span key={key} data-testid="exception-flag" data-kind={f.kind} data-date={f.date} {...(f.minutes != null ? { 'data-minutes': f.minutes } : {})} {...(f.over_minutes != null ? { 'data-over-minutes': f.over_minutes } : {})} style={{ color: C.amber }}>
      {/* The short name and the amount first, so the narrow table column says what it is; then the check's own sentence. */}
      <b style={{ fontWeight: 600 }}>{SHORT[f.kind]}{amountWords(f) ? ` ${amountWords(f)}` : ''}{f.over_minutes != null ? ` (${f.over_minutes} min over)` : ''}.</b> <span className="ex-full">{f.text}</span>{' '}
    </span>
  )
  const approve = async (key: string, url: string, method: string, body: unknown, words: (j: { approved?: number; held?: number }) => string) => {
    setBusy(key); setSaid('')
    const r = await saveFetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (r.ok) { setSaid(words(await r.clone().json().catch(() => ({})))); setFix(null); onChanged() }
    await load(); setBusy('')
  }
  const HEADS: Array<[SortKey, string]> = [['name', 'Name'], ['area', 'Area'], ['day', 'Day'], ['rostered', 'Rostered'], ['clocked', 'Clocked'], ['wrong', 'What is wrong'], ['dollars', 'Pay']]
  return (
    <section aria-label="Timesheet check" className="ex" style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: '14px 16px', marginBottom: 16, color: C.text }}>
      {/* TEAM-7 — a laptop gets a table, one 32px line per person and day; a phone gets the same lines as cards. One DOM, two layouts. */}
      <style>{EX_CSS}</style>
      <div className="ex-top">
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>{people.length ? `${people.length} ${people.length === 1 ? 'person' : 'people'}, ${flagCount} ${flagCount === 1 ? 'thing' : 'things'} to look at` : d.clean.length ? 'No problems this week' : 'All approved'}{d.running ? <span style={{ color: C.muted, fontWeight: 400, fontSize: 14 }}>, {d.running} still working</span> : null}</h2>
        {people.length > 1 && <input data-testid="exceptions-search" type="search" aria-label="Search by name" value={q} onChange={e => setQ(e.target.value)} placeholder="Search by name" className="ex-search" style={field} />}
        {d.period && <PeriodClose p={d.period} week={weekStart} onDone={words => { setSaid(words); void load(); onChanged() }} />}
        {said && <span role="status" style={{ fontSize: 14, color: C.green }}>{said}</span>}
      </div>
      {!d.roster_published && <p style={{ margin: '4px 0 0', fontSize: 13.5, color: C.muted, lineHeight: 1.45 }}>No roster was published for this week, so Aria can&apos;t say who was late.</p>}
      {/* TEAM-3 — overtime before it happens, from hours clocked so far and the published shifts still to come. */}
      {(d.ahead ?? []).map(a => <p key={a.staff_member_id} style={{ margin: '4px 0 0', fontSize: 14, color: C.amber, lineHeight: 1.45 }}>Coming up: {a.text}</p>)}
      {q && !shown.length && <p style={{ margin: '8px 0 0', fontSize: 14, color: C.muted }}>Nobody with something to look at is called &ldquo;{q}&rdquo;.</p>}
      {shown.length > 0 && <div className="ex-line ex-head" role="row">
        {HEADS.map(([key, words]) => <button key={key} type="button" data-testid="exceptions-sort" data-col={key} aria-pressed={sort.key === key} data-dir={sort.key === key ? sort.dir : undefined} title={`Sort by ${words.toLowerCase()}`} onClick={() => setSort(v => ({ key, dir: v.key === key && v.dir === 'up' ? 'down' : 'up' }))}>{words}{sort.key === key ? (sort.dir === 'up' ? ' ▲' : ' ▼') : ''}</button>)}
        <span />
      </div>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {shown.map(({ row: r, lines }) => (
          <li key={r.key} data-testid="exceptions-row" data-staff-id={r.staff_member_id ?? 'unknown'} className="ex-person">
            {lines.map((l, i) => { const s = l.sheet, a = l.absent, missed = l.flags.find(f => f.kind === 'missed-clock-out'), claim = l.notes.some(n => n.kind === 'wrong'); return (
              <div key={l.key}>
                <div className="ex-line" role="row">
                  <span className={i ? 'ex-name ex-again' : 'ex-name'} title={r.name}><b>{r.name}</b></span>
                  <span className={i ? 'ex-again' : undefined} title={r.area ?? 'Area not recorded'}><i className="ex-lab">Area </i>{r.area ?? <span style={{ color: C.muted }}>not recorded</span>}</span>
                  <span><i className="ex-lab">Day </i>{dayWords(l.date)}</span>
                  <span><i className="ex-lab">Rostered </i>{l.rostered ?? <span style={{ color: C.muted }}>not rostered</span>}</span>
                  <span><i className="ex-lab">Clocked </i>{l.clocked ?? <span style={{ color: C.muted }}>no clock-in</span>}</span>
                  <span className="ex-wrong" title={[...l.flags.map(f => f.text), ...l.notes.map(n => n.text)].join(' ')}>
                    {l.flags.map((f, n) => flagLine(f, l.key + f.kind + n))}
                    {l.notes.map((n, k) => <span key={n.kind + k} data-testid="exception-note" data-kind={n.kind} data-date={n.date} style={{ color: C.amber }}>{n.text} </span>)}
                  </span>
                  <span className="ex-pay"><i className="ex-lab">Pay </i>{l.pay_cents != null ? `$${(l.pay_cents / 100).toFixed(2)}` : <span style={{ color: C.muted }}>{s && !s.to ? 'not finished' : s ? 'unknown' : 'none'}</span>}</span>
                  <span className="ex-acts">
                    {s?.to && !s.approved && <button type="button" disabled={!!busy} style={btn(false)} onClick={() => void approve(s.id, `/api/staff/timesheets/${s.id}`, 'PATCH', { approved: true }, () => `${s.name} approved.`)}>{busy === s.id ? 'Saving…' : 'Approve'}</button>}
                    {s && claim && <KeepHours id={s.id} first={r.name.split(' ')[0]} onDone={() => { setSaid(`${r.name.split(' ')[0]} has been told.`); void load(); onChanged() }} />}
                    {s && !s.approved && <button type="button" data-testid="exception-fix" data-kind={missed ? 'missed-clock-out' : l.flags[0]?.kind ?? 'other'} style={btn(!s.to)} aria-expanded={fix === l.key} onClick={() => setFix(fix === l.key ? null : l.key)}>{s.to ? 'Fix' : 'Add finish'}</button>}
                    {a && <button type="button" data-testid="exception-fix" data-kind="never-clocked-in" style={btn(false)} aria-expanded={fix === l.key} onClick={() => setFix(fix === l.key ? null : l.key)}>Add hours</button>}
                    {/* TEAM-2 — ask the person; they answer in their app. Not offered again while a question is open. */}
                    {s && s.staff_member_id && !s.issues.some(x => x.kind === 'query' && x.text.endsWith('No answer yet.')) && <AskAboutHours sheetId={s.id} first={s.name.split(' ')[0]} onAsked={() => { setSaid(`Asked ${s.name.split(' ')[0]}. Their answer will show here.`); void load() }} />}
                    {r.staff_member_id && <a data-testid="exception-open-timecard" href={card(r.staff_member_id)} style={{ ...btn(false), display: 'inline-flex', alignItems: 'center', textDecoration: 'none', color: C.green }}>Timecard</a>}
                  </span>
                </div>
                {s?.approved && claim && <p className="ex-more" style={{ color: C.muted }}>These hours are approved, so they are not changed here. To fix them, open the timecard: once the week is closed, a correction goes into the next pay.</p>}
                {(s?.history ?? []).map(h => <p key={h} className="ex-more" style={{ color: C.muted }}>{h}</p>)}
                {fix === l.key && s && <div className="ex-more"><Fix s={s} busy={busy === s.id} missed={!!missed} onCancel={() => setFix(null)} onSave={(body) => void approve(s.id, `/api/staff/timesheets/${s.id}`, 'PATCH', body, () => 'Times saved.')} /></div>}
                {fix === l.key && a && <div className="ex-more"><AddWorked a={a} busy={busy === l.key} onCancel={() => setFix(null)} onSave={body => void approve(l.key, '/api/staff/timesheets', 'POST', body, () => `Hours added for ${r.name}.`)} /></div>}
              </div>
            ) })}
          </li>
        ))}
      </ul>
      {clean.length > 0 && (
        <div style={{ borderTop: '1px solid ' + C.line, marginTop: look.length ? 0 : 10, paddingTop: 12 }}>
          <button type="button" disabled={!!busy} style={{ ...btn(true), width: '100%' }} onClick={() => void approve('all', '/api/staff/timesheets/review', 'POST', { week_start: weekStart, ids: d.clean }, j => `${j.approved ?? 0} approved.${j.held ? ` ${j.held} changed since you opened this, so they were left.` : ''}`)}>{busy === 'all' ? 'Approving…' : `Approve ${clean.length} clean timesheet${clean.length > 1 ? 's' : ''} ($${(total / 100).toFixed(2)})`}</button>
          <details style={{ marginTop: 6, fontSize: 14, color: C.muted }}><summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer' }}>See them</summary>{clean.map(s => <p key={s.id} style={{ margin: '4px 0', display: 'flex', justifyContent: 'space-between', gap: 10 }}><span>{s.name}, {day(s.date)}</span><span style={{ textAlign: 'right' }}>{s.from}–{s.to}, {s.hours} h, ${((s.pay_cents ?? 0) / 100).toFixed(2)}</span></p>)}</details>
        </div>
      )}
      <p style={{ margin: '10px 0 0', fontSize: 13.5, color: C.muted, lineHeight: 1.45 }}>Pay is each person&apos;s rate with award weekend, evening and holiday rates. Clean means on time, a break where one was due, clocked out, and a pay rate on file.</p>
      {d.rules && <AutoRule rules={d.rules} onSaved={() => void load()} />}
    </section>
  )
}

const SHORT: Record<Flag['kind'], string> = { 'missed-clock-out': 'No clock-out', 'late-in': 'Late', 'early-out': 'Left early', 'long-break': 'Long break', 'extra-time': 'Extra time', 'never-clocked-in': 'Never clocked in', 'no-roster': 'Not rostered', 'short-break': 'Short break', 'missed-break': 'No break', overlap: 'Overlap', 'no-rate': 'No pay rate' }

/** TEAM-8 — the person says the hours are wrong and the manager does not agree: they stay, with a reason the person reads. */
function KeepHours({ id, first, onDone }: { id: string; first: string; onDone: () => void }) {
  const [open, setOpen] = useState(false), [why, setWhy] = useState(''), [busy, setBusy] = useState(false), [no, setNo] = useState('')
  const go = async () => {
    setBusy(true); setNo('')
    const r = await saveFetch(`/api/staff/timesheets/${id}/keep`, { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: why }) })
    const j = await r.clone().json().catch(() => null) as { error?: string } | null
    setBusy(false)
    if (r.ok) { setOpen(false); onDone() } else setNo(j?.error ?? 'That did not go through. Please try again.')
  }
  if (!open) return <button type="button" data-testid="exception-keep" style={btn(false)} onClick={() => setOpen(true)}>Keep as is</button>
  return <div style={{ flex: '1 1 100%', marginTop: 8, whiteSpace: 'normal' }}>
    <label style={{ display: 'block', fontSize: 14, color: C.text }}>Why the hours stay. {first} reads this.<input value={why} maxLength={300} onChange={e => setWhy(e.target.value)} style={field} /></label>
    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button type="button" data-testid="exception-keep-send" disabled={busy || why.trim().length < 3} style={btn(true)} onClick={() => void go()}>{busy ? 'Saving…' : 'Keep them'}</button><button type="button" style={btn(false)} onClick={() => { setOpen(false); setNo('') }}>Cancel</button></div>
    {no && <p role="alert" style={{ margin: '6px 0 0', fontSize: 14, color: C.amber }}>{no}</p>}
  </div>
}

/** TEAM-7 job 9 — close and lock the pay period, in two clicks. The server refuses while anything in it is not approved, and says what. */
function PeriodClose({ p, week, onDone }: { p: NonNullable<Review['period']>; week: string; onDone: (words: string) => void }) {
  const [ask, setAsk] = useState(false), [busy, setBusy] = useState(false), [no, setNo] = useState('')
  const closed = p.state === 'closed', dates = `${dayWords(p.from)} to ${dayWords(p.to)}`
  if (!closed && !p.can_close) return null
  const close = async () => {
    setBusy(true); setNo('')
    const r = await saveFetch('/api/staff/timesheets/period', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ week_start: week }) })
    const j = await r.clone().json().catch(() => null) as { error?: string } | null
    setBusy(false)
    if (r.ok) { setAsk(false); onDone('Pay period closed and locked.') } else setNo(j?.error ?? `Not closed (${r.status}).`)
  }
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginLeft: 'auto', fontSize: 14 }}>
      {ask && !closed && <span style={{ color: C.muted, lineHeight: 1.4 }}>{no ? <span role="alert" style={{ color: C.amber }}>{no}</span> : `Close ${dates}? Nobody can change these hours afterwards. It cannot be opened again; a fix is a correction in the next pay.`}</span>}
      {ask && !closed && <button type="button" data-testid="period-close-confirm" disabled={busy} style={{ ...btn(true), minHeight: 36 }} onClick={() => void close()}>{busy ? 'Closing…' : 'Yes, close and lock'}</button>}
      <button type="button" data-testid="period-close" data-from={p.from} data-to={p.to} data-state={p.state} disabled={closed} style={{ ...btn(false), minHeight: 36, opacity: closed ? .85 : 1, cursor: closed ? 'default' : 'pointer' }} onClick={() => { setAsk(!ask); setNo('') }}>{closed ? `Pay period closed and locked (${dates})` : ask ? 'Not now' : 'Close pay period'}</button>
    </span>
  )
}

const EX_CSS = `
.ex-top{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:6px}
.ex-search{max-width:260px;min-height:32px!important;font-size:14px!important;padding:2px 10px!important}
.ex-line{display:grid;grid-template-columns:130px 90px 84px 88px 88px minmax(0,1fr) 66px 276px;gap:6px;align-items:center;min-height:32px;padding:0 4px;font-size:14px;border-top:1px solid var(--divider, rgba(232,237,231,.1))}
.ex-line>span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.ex-head{position:sticky;top:0;z-index:2;background:var(--bg-surface, #16211b);min-height:28px;border-top:none;border-bottom:1px solid var(--divider, rgba(232,237,231,.2))}
.ex-head button{all:unset;cursor:pointer;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-secondary, #A8B5A8);font-weight:600;white-space:nowrap}
.ex-head button[aria-pressed=true]{color:var(--text-primary, #E8EDE7)}
.ex-head button:focus-visible{outline:2px solid var(--team-accent, #7FB897);outline-offset:2px}
.ex-again{visibility:hidden}
.ex-full{opacity:.85}
.ex-lab{display:none;font-style:normal;color:var(--text-secondary, #A8B5A8)}
.ex-pay{text-align:right}
.ex-line>.ex-acts{display:flex;gap:4px;justify-content:flex-end;overflow:visible!important}
.ex-acts button,.ex-acts a{min-height:26px!important;padding:0 8px!important;font-size:13px!important;border-radius:7px!important;max-width:78px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:inline-block!important;line-height:24px}
.ex-more{margin:0;padding:4px 4px 8px;font-size:13.5px;line-height:1.45}
@media (max-width:980px){
  .ex-line{display:block;padding:12px 0;min-height:0}
  /* The sort stays on a phone, as a row of words that wraps. It is an .ex-line too, so both names are needed to be stronger than the line above. */
  .ex-line.ex-head{display:flex;flex-wrap:wrap;gap:0 18px;position:static;padding:0;align-items:center}
  .ex-line.ex-head>span{display:none}
  .ex-head button{min-height:44px;font-size:13px}
  .ex-line>span{display:block;white-space:normal;margin:2px 0}
  .ex-name{font-size:15px}
  .ex-again{visibility:visible}
  .ex-lab{display:inline}
  .ex-pay{text-align:left}
  .ex-line>.ex-acts{display:flex;justify-content:flex-start;align-items:center;flex-wrap:wrap;gap:8px;margin-top:8px}
  .ex-acts button,.ex-acts a{min-height:44px!important;padding:0 14px!important;font-size:14px!important;border-radius:10px!important;max-width:none;line-height:42px}
  .ex-search{max-width:none;min-height:44px!important;font-size:16px!important}
}
`

function Fix({ s, busy, missed, onSave, onCancel }: { s: Checked; busy: boolean; /** TEAM-7 — a missed clock-out: the finish is offered as the rostered finish and the reason is already written, so Save is the second click. */ missed?: boolean; onSave: (b: Record<string, unknown>) => void; onCancel: () => void }) {
  const [from, setFrom] = useState(s.from), [to, setTo] = useState(s.to ?? s.planned?.slice(-5) ?? ''), [brk, setBrk] = useState('')
  const [why, setWhy] = useState(missed ? 'Forgot to clock out' : '')
  const next = new Date(Date.parse(s.date + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10)
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
        <label style={{ fontSize: 13.5, color: C.muted }}>Start<input type="time" value={from} onChange={e => setFrom(e.target.value)} style={field} /></label>
        <label style={{ fontSize: 13.5, color: C.muted }}>Finish<input data-testid="exception-fix-finish" type="time" value={to} onChange={e => setTo(e.target.value)} style={field} /></label>
        <label style={{ fontSize: 13.5, color: C.muted }}>Break, min<input inputMode="numeric" value={brk} placeholder="same" onChange={e => setBrk(e.target.value.replace(/\D/g, ''))} style={field} /></label>
      </div>
      {missed && <p style={{ margin: '6px 0 0', fontSize: 13.5, color: C.muted, lineHeight: 1.45 }}>{s.planned ? `The finish offered is the rostered one (${s.planned.slice(-5)}). Change it if they left at another time.` : 'There was no rostered shift, so there is no finish to offer. Type the time they left.'}</p>}
      <label style={{ display: 'block', fontSize: 13.5, color: C.muted, marginTop: 8 }}>Why (kept with the change)<input data-testid="exception-fix-reason" value={why} onChange={e => setWhy(e.target.value)} placeholder="For example: forgot to clock out" style={field} /></label>
      {/* A finish at or before the start is after midnight. No zone is sent: the server reads it as the venue's time. */}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}><button type="button" data-testid="exception-fix-confirm" disabled={!from || !to || !why.trim() || busy} style={btn(true)} onClick={() => onSave({ clock_in: `${s.date}T${from}:00`, clock_out: `${to <= from ? next : s.date}T${to}:00`, ...(brk ? { break_minutes: Number(brk) } : {}), reason: why.trim() })}>{busy ? 'Saving…' : 'Save times'}</button><button type="button" style={btn(false)} onClick={onCancel}>Cancel</button></div>
      {!why.trim() && <p style={{ margin: '6px 0 0', fontSize: 13.5, color: C.muted }}>Say why, so the change can be explained later.</p>}
    </div>
  )
}

/** TEAM-7 — rostered and never clocked in, but they did work: add the hours, starting from the rostered times, with a reason. Owner only (the server refuses anyone else). */
function AddWorked({ a, busy, onSave, onCancel }: { a: Absent; busy: boolean; onSave: (b: Record<string, unknown>) => void; onCancel: () => void }) {
  const [from, setFrom] = useState(a.planned.slice(0, 5)), [to, setTo] = useState(a.planned.slice(-5)), [brk, setBrk] = useState(''), [why, setWhy] = useState('')
  const next = new Date(Date.parse(a.date + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10)
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
        <label style={{ fontSize: 13.5, color: C.muted }}>Start<input type="time" value={from} onChange={e => setFrom(e.target.value)} style={field} /></label>
        <label style={{ fontSize: 13.5, color: C.muted }}>Finish<input type="time" value={to} onChange={e => setTo(e.target.value)} style={field} /></label>
        <label style={{ fontSize: 13.5, color: C.muted }}>Break, min<input inputMode="numeric" value={brk} placeholder="0" onChange={e => setBrk(e.target.value.replace(/\D/g, ''))} style={field} /></label>
      </div>
      <label style={{ display: 'block', fontSize: 13.5, color: C.muted, marginTop: 8 }}>Why (kept with the entry)<input value={why} onChange={e => setWhy(e.target.value)} placeholder="For example: the clock was down" style={field} /></label>
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}><button type="button" disabled={!from || !to || !why.trim() || busy} style={btn(true)} onClick={() => onSave({ staff_member_id: a.staff_member_id, clock_in: `${a.date}T${from}:00`, clock_out: `${to <= from ? next : a.date}T${to}:00`, break_minutes: Number(brk) || 0, reason: why.trim(), notes: why.trim() })}>{busy ? 'Saving…' : 'Add these hours'}</button><button type="button" style={btn(false)} onClick={onCancel}>Cancel</button></div>
      <p style={{ margin: '6px 0 0', fontSize: 13.5, color: C.muted, lineHeight: 1.45 }}>If they did not come in, there is nothing to add: the line stays here as a record that the shift was not worked.</p>
    </div>
  )
}

/** TEAM-3 — the owner's rule: clean timesheets approve themselves overnight, inside a tolerance the owner picks. Off until switched on. */
function AutoRule({ rules, onSaved }: { rules: { auto_approve: boolean; tolerance_min: number; can_change: boolean }; onSaved: () => void }) {
  const [on, setOn] = useState(rules.auto_approve), [tol, setTol] = useState(rules.tolerance_min || 10), [busy, setBusy] = useState(false)
  const save = async (nextOn: boolean, nextTol: number) => {
    setBusy(true); setOn(nextOn); setTol(nextTol)
    const r = await saveFetch('/api/staff/timesheets/rules', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ auto_approve: nextOn, tolerance_min: nextTol }) })
    setBusy(false)
    if (r.ok) onSaved(); else { setOn(rules.auto_approve); setTol(rules.tolerance_min || 10) }
  }
  if (!rules.can_change) return rules.auto_approve ? <p style={{ margin: '10px 0 0', fontSize: 13.5, color: C.muted, lineHeight: 1.45 }}>The owner&apos;s rule approves timesheets within {rules.tolerance_min} minutes of the roster overnight.</p> : null
  return (
    <div style={{ borderTop: '1px solid ' + C.line, marginTop: 12, paddingTop: 10 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 14.5, cursor: 'pointer' }}>
        <input type="checkbox" role="switch" checked={on} disabled={busy} onChange={e => void save(e.target.checked, tol)} style={{ width: 22, height: 22, accentColor: C.deep, flexShrink: 0 }} />
        <span>Approve clean timesheets by themselves overnight</span>
      </label>
      {on && <label style={{ display: 'block', fontSize: 14, color: C.muted, marginTop: 4 }}>Counts as on time within
        <select value={tol} disabled={busy} onChange={e => void save(true, Number(e.target.value))} style={{ ...field, width: 'auto', marginLeft: 8 }}>{[5, 10, 15, 20, 30].map(m => <option key={m} value={m} style={{ color: 'var(--text-primary, #E8EDE7)', background: 'var(--team-field, #1A2620)' }}>{m} minutes</option>)}</select>
      </label>}
      <p style={{ margin: '6px 0 0', fontSize: 13.5, color: C.muted, lineHeight: 1.45 }}>Only a timesheet that matches a published shift, with its break and a pay rate, an hour after it finished. The hours approved are the hours clocked, never trimmed to the roster. Overtime, missed breaks and anything typed in later still wait for you.</p>
    </div>
  )
}
