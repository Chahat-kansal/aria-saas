'use client'
/**
 * TEAM-1 — the staff app's home. It answers, in this order: am I on the clock, when do I work, what changed, who needs an answer
 * from me, what do I need to know, what will I get. One request (/api/staff/portal/home).
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import type { HomeData } from '@/lib/staff/portal-home'
import { askFor } from '@/lib/staff/my-asks'
import { answerOf } from '@/lib/staff/next-up'
import { timedFetch } from '@/lib/staff/timed-fetch'
import { pressHeld } from '@/lib/staff/portal-words-load'
import { venueHm, venueYmd } from '@/lib/ui/venue-time'
import { Clock } from '@/components/staff-app/Clock'
import { around, HERE } from '@/components/staff-app/around'
import { MyShift, Waits } from '@/components/staff-app/MyShift'
import { Got, OpenShift } from '@/components/staff-app/OpenShift'
import { FirstDays } from '@/components/staff-app/Papers'
import { InstallCard } from '@/components/staff-app/Install'
import { saysNew } from '@/components/staff-app/new-count'
import { Btn, Card, Failed, FIELD, fs, hoursWords, money, Note, Own, PageTop, Row, Rows, send, Skeleton, T, Title } from '@/components/staff-app/ui'
import { useWords } from '@/components/staff-app/words'

const KEEP = 'aria-staff-home'
const link: React.CSSProperties = { color: T.deep, fontSize: fs(14.5), fontWeight: 600, padding: '12px 4px', margin: '-12px -4px' }

/** Before the answer. The same on the server and on the phone. */
export function HomeWaiting() { const { w } = useWords(); return <div><PageTop title={w('Home')} /><Skeleton blocks={[70, 190, 110, 150]} /></div> }
/** What the server put in the page is this moment's answer; older than this (a tab brought back) and it is asked for again. */
const FRESH_MS = 60_000

/** `first` = the answer the server put in the very first page (app/staff-first-answer). null or absent = the page asks for it, as always. */
export function Home({ first }: { first?: HomeData | null }) {
  const [d, setD] = useState<HomeData | null>(first ?? null), [state, setState] = useState<'loading' | 'ok' | 'none' | 'failed'>(first ? 'ok' : 'loading'), [stale, setStale] = useState(false), [said, setSaid] = useState(''), [all, setAll] = useState(false), { w: t, day, known, times, clock } = useWords()
  const load = useCallback(async () => {
    try {
      const r = await timedFetch('/api/staff/portal/home')
      if (r.status === 401) { setState('none'); return }
      if (!r.ok) throw new Error()
      const j = await r.json() as HomeData
      // TEAM-2 — with no signal the app's own kept copy answers; say so rather than pass it off as current.
      setD(j); setState('ok'); setStale(r.headers.get('x-aria-kept') === '1'); saysNew(j.unread + j.alerts_new)
      try { sessionStorage.setItem(KEEP, JSON.stringify(j)) } catch { /* private mode */ }
    } catch { setStale(true); setState(s => (s === 'ok' ? s : 'failed')) }
  }, [])
  useEffect(() => {
    // The last answer from this visit is drawn straight away, then replaced.
    if (first) { saysNew(first.unread + first.alerts_new); try { sessionStorage.setItem(KEEP, JSON.stringify(first)) } catch { /* private mode */ } }
    else try { const was = sessionStorage.getItem(KEEP); if (was) { setD(JSON.parse(was) as HomeData); setState('ok') } } catch { /* none */ }
    if (!first || Math.abs(Date.now() - Date.parse(first.now)) > FRESH_MS) void load()
    const back = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [load, first])
  // After this page's own effects, and those of the pieces in it: what a press needs is ready.
  useEffect(() => { if (first === undefined) return; const t = setTimeout(pressHeld); return () => clearTimeout(t) }, [first])

  if (state === 'none') return (
    <Card style={{ marginTop: 40, textAlign: 'center' }}>
      <h1 data-testid="page-title" style={{ fontSize: fs(24), fontWeight: 700, color: T.ink, margin: 0 }}>{t('Your login isn’t on a team yet')}</h1>
      <p style={{ fontSize: fs(15), color: T.muted, lineHeight: 1.5 }}>{t('Ask your manager to send you an invite to this email address.')}</p>
      <Link href="/staff/login" style={link}>{t('Sign in with another address')}</Link>
    </Card>
  )
  if (!d) return state === 'failed' ? <div><PageTop title={t('Home')} /><Failed what={t('Your page')} onTry={() => { setState('loading'); void load() }} /></div> : <HomeWaiting />

  // `next` is missing on a copy kept from before this version, until the first fresh answer lands.
  const next = d.shifts.find(s => s.shift_id === (d.next ? d.next.shift_id : d.shifts[0]?.shift_id)), asks = d.asks.filter(a => a.kind !== 'claim'), opens = d.open_asks ?? [], rest = d.shifts.filter(s => s !== next && s.start_time.slice(0, 10) <= d.weeks[0].to), [week, last] = d.weeks
  const forMe = asks.filter(a => !a.mine && a.stage === 'colleague'), waiting = asks.filter(a => (a.mine || a.stage === 'owner') && !(a.mine && a.shift_id === next?.shift_id))
  // The answer to an open shift is said on that shift, below, not twice.
  const free = d.open.filter(o => !opens.some(a => a.shift_id === o.id)), changed = d.changed.filter(c => !opens.some(o => c.key === 'r' + o.request_id))
  const hour = Number(new Intl.DateTimeFormat('en-AU', { hour: '2-digit', hourCycle: 'h23', timeZone: d.timezone }).format(new Date(d.now)))
  return (
    <div>
      <PageTop title={around(t(hour < 12 ? 'Morning, {name}' : hour < 17 ? 'Afternoon, {name}' : 'Evening, {name}', { name: HERE }), d.me.first)} sub={day(d.today, { weekday: 'long', day: 'numeric', month: 'long' })} />
      {stale && <div style={{ marginBottom: 14 }}><Note tone="warn"><b data-testid="saved-at" data-at={d.now}>{t('Saved at {time}.', { time: clock(venueHm(d.now, d.timezone)) })}</b> {t('No connection just now, so anything newer is not here.')}</Note></div>}
      {/* TEAM-8 — "when do I work next" is the first thing on the page. On the clock, the clock is: its buttons are what is needed then. */}
      {d.clock.state !== 'out' && <div style={{ marginBottom: 14 }}><Clock d={d} onDone={load} /></div>}
      <section data-testid="next-shift" data-case={d.next ? answerOf(d.next.case) : undefined} aria-label={t('When you work next')} {...(next ? { 'data-shift-id': next.shift_id, 'data-day': next.start_time.slice(0, 10), 'data-start': next.start_time.slice(11, 16), 'data-end': next.end_time.slice(11, 16) } : {})}>
        {d.next && <h2 style={{ fontSize: fs(18), fontWeight: 700, color: T.ink, margin: '0 0 6px', lineHeight: 1.3 }}>{known(d.next.title)}</h2>}
        {next ? <>{d.next?.words && <p style={{ margin: '0 0 8px', fontSize: fs(15), color: T.muted, lineHeight: 1.45 }}>{known(d.next.words)}</p>}<MyShift s={next} today={d.today} mates={d.with[next.shift_id]} onDone={load} ask={askFor(asks, next.shift_id)} /></>
          : <Card><p style={{ margin: 0, fontSize: fs(15.5), color: T.ink, lineHeight: 1.5 }}>{d.next?.words ? known(d.next.words) : t('Your shifts show here as soon as the roster is published.')}</p></Card>}
      </section>
      {d.clock.state === 'out' && <div style={{ marginTop: 14 }}><Clock d={d} onDone={load} /></div>}
      <FirstDays />
      <div style={{ marginTop: 14 }}><InstallCard /></div>

      {changed.length > 0 && <><Title>{t('What changed')}</Title><Card>{changed.map((c, i) => <p key={c.key} style={{ margin: i ? '10px 0 0' : 0, paddingTop: i ? 10 : 0, borderTop: i ? '1px solid ' + T.line : 'none', fontSize: fs(15), lineHeight: 1.45, color: T.ink }}>{known(c.text)}</p>)}</Card></>}

      <Title right={<Link href="/staff/portal/schedule" style={link}>{t('My roster')}</Link>}>{t(rest.length ? 'Also this week' : 'Weeks and months')}</Title>
      {rest.length > 0 && <Rows>{rest.map(s => <Row key={s.shift_id} href="/staff/portal/schedule" title={day(s.start_time, { weekday: 'long', day: 'numeric', month: 'short' })} sub={<>{times(s.start_time, s.end_time)}{s.area_name && <>, <Own>{s.area_name}</Own></>}</>} right={<b style={{ fontWeight: 600, color: s.declined_at ? T.red : s.confirmed_by_staff ? T.deep : T.amber }}>{s.declined_at ? t('Can\'t') : s.confirmed_by_staff ? `✓ ${t('Yes')}` : t('Confirm')}</b>} />)}</Rows>}

      {forMe.length > 0 && <><Title>{t('Someone is asking you')}</Title>{forMe.map(a => <Ask key={a.id} a={a} onDone={load} />)}</>}
      {waiting.length > 0 && <><Title>{t('Waiting for an answer')}</Title>{waiting.map(a => <Ask key={a.id} a={a} onDone={load} />)}</>}
      {said && <Note tone="good">{said}</Note>}
      <div id="open-shifts" style={{ scrollMarginTop: 12 }}><Title>{t('Open shifts')}</Title></div>
      {opens.map(o => <Got key={o.request_id} o={o} pay={d.open.find(x => x.id === o.shift_id)?.adds_cents} onDone={load} />)}
      {free.slice(0, all ? undefined : 6).map(o => <OpenShift key={o.id} o={o} onDone={m => { setSaid(m); void load() }} />)}
      {free.length > 6 && !all && <Btn kind="plain" style={{ width: '100%', marginBottom: 10 }} onClick={() => setAll(true)}>{t('Show {n} more', { n: free.length - 6 })}</Btn>}
      {!free.length && <p style={{ margin: '0 0 10px', fontSize: fs(15), color: T.muted }}>{t(opens.length ? 'Nothing else you can take right now.' : 'None you can take right now.')}</p>}<OnCall on={d.on_call} onDone={load} />

      <Handover d={d} onDone={load} />
      {!!d.years?.length && <div data-years><Title>{t('Years here')}</Title><Card>{d.years.map((y, i) => <p key={y.id} style={{ margin: i ? '6px 0 0' : 0, fontSize: fs(15.5), lineHeight: 1.45, color: T.ink }}><b>{y.me ? t('You') : <Own>{y.name}</Own>}</b>: {y.years === 1 ? t('1 year here') : t('{n} years here', { n: y.years })}</p>)}</Card></div>}
      {d.notices.length > 0 && <><Title>{t('From your manager')}</Title>{d.notices.map(n => <Card key={n.id} style={{ marginBottom: 10 }}><b style={{ fontSize: fs(15.5), color: T.ink }}><Own>{n.title}</Own></b><p style={{ margin: '4px 0 0', fontSize: fs(15), lineHeight: 1.5, color: T.ink, whiteSpace: 'pre-wrap' }}><Own>{n.body}</Own></p></Card>)}</>}

      {d.papers.length > 0 && <><Title right={<Link href="/staff/portal/documents" style={link}>{t('Add new one')}</Link>}>{t('Certificates')}</Title><Card accent={d.papers.some(p => p.expired) ? T.red : T.amber}>{d.papers.map(p => <p key={p.what} style={{ margin: '2px 0', fontSize: fs(15), color: p.expired ? T.red : T.ink }}><b><Own>{p.what}</Own></b>: {known(p.words.toLowerCase())}</p>)}</Card></>}

      <Title right={<Link href="/staff/portal/timesheets" style={link}>{t('Every shift')}</Link>}>{t('Hours and pay')}</Title>
      <Card>
        {([{ w: week, name: 'This week so far' }, { w: last, name: 'Last week' }] as const).map(({ w, name }, i) => (
          <div key={name} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline', paddingTop: i ? 12 : 0, marginTop: i ? 12 : 0, borderTop: i ? '1px solid ' + T.line : 'none' }}>
            <div><div style={{ fontSize: fs(14), color: T.muted }}>{t(name)}</div><div style={{ fontSize: fs(22), fontWeight: 600, color: T.ink, fontVariantNumeric: 'lining-nums' }}>{hoursWords(w.hours)}</div></div>
            <div style={{ textAlign: 'right', fontSize: fs(15), color: T.ink }}>{!w.shifts ? '' : w.pay_cents === null ? <span style={{ color: T.muted, fontSize: fs(14) }}>{t('Pay unknown: no rate on file. Ask your manager.')}</span> : <><b style={{ fontSize: fs(17) }}>{t('about {amount}', { amount: money(w.pay_cents) })}</b><br /><span style={{ fontSize: fs(14), color: T.muted }}>{w.waiting ? t('{n} not approved yet', { n: w.waiting }) : t('All approved')}</span></>}</div>
          </div>
        ))}
        {(week.pay_cents !== null || last.pay_cents !== null) && (week.shifts + last.shifts > 0) && <p style={{ fontSize: fs(14), color: T.muted, margin: '12px 0 0', lineHeight: 1.45 }}>{t('Before tax, at your rate with weekend, evening and holiday rates. Your payslip is the final figure.')}</p>}
      </Card>

      <Title right={<Link href="/staff/portal/leave" style={link}>{t('Ask for leave')}</Link>}>{t('Leave')}</Title>
      <Card>
        {d.balances.length ? d.balances.map(b => <p key={b.leave_type} style={{ margin: '3px 0', fontSize: fs(15), color: T.ink }}><b>{b.leave_type === 'annual' ? t('{n} days annual leave', { n: b.remaining_days }) : b.leave_type === 'sick' ? t('{n} days sick and carer’s leave', { n: b.remaining_days }) : t('{n} days {kind}', { n: b.remaining_days, kind: known(b.leave_type) })}</b><span style={{ color: T.muted, fontSize: fs(14) }}>, {t('counted from {day}', { day: day(b.as_at) })}</span></p>)
          : <p style={{ margin: 0, fontSize: fs(15), color: T.muted, lineHeight: 1.45 }}>{d.me.employment_type === 'casual' ? t('Casual shifts have no paid leave balance. You can still ask for days off.') : t('Your manager has not added your leave balance yet.')}</p>}
        {d.leave_waiting > 0 && <p style={{ margin: '8px 0 0', fontSize: fs(14.5), color: T.amber }}>{d.leave_waiting === 1 ? t('1 request waiting for your manager.') : t('{n} requests waiting for your manager.', { n: d.leave_waiting })}</p>}
      </Card>
    </div>
  )
}

function Ask({ a, onDone }: { a: HomeData['asks'][number]; onDone: () => void }) {
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), { w, known } = useWords()
  const go = async (answer: string) => { setBusy(answer); setErr(''); const r = await send('/api/staff/portal/requests', 'PATCH', { id: a.id, answer }); setBusy(''); if (r.ok) onDone(); else setErr(r.error) }
  const mine = a.mine || a.stage === 'owner'
  return (
    <Card style={{ marginBottom: 10 }}><div {...(mine ? { 'data-testid': 'request-waiting', 'data-request-id': a.id, 'data-on': a.stage === 'owner' ? 'manager' : 'colleague' } : { 'data-testid': 'request-ask', 'data-request-id': a.id })}>
      <p style={{ margin: 0, fontSize: fs(15.5), lineHeight: 1.45, color: T.ink }}>{known(a.words)}.</p>
      {a.message && <p style={{ margin: '4px 0 0', fontSize: fs(14.5), color: T.muted }}>“<Own>{a.message}</Own>”</p>}
      {mine ? <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 6 }}><span style={{ fontSize: fs(14), color: T.muted }}><Waits ask={a} /></span>{a.mine && <Btn kind="plain" style={{ minHeight: 44 }} busy={busy === 'withdraw'} onClick={() => void go('withdraw')}>{w('Take it back')}</Btn>}</div>
        : <div style={{ display: 'flex', gap: 10, marginTop: 12 }}><Btn style={{ flex: 1 }} busy={busy === 'yes'} onClick={() => void go('yes')}>{w('Yes, I can')}</Btn><Btn kind="plain" style={{ flex: 1 }} busy={busy === 'no'} onClick={() => void go('no')}>{w('Not me')}</Btn></div>}
      {err && <Note>{err}</Note>}
    </div></Card>
  )
}

/** Last-minute shifts: a person can say they are happy to hear about them at any hour. Their own choice, off unless they turn it on. */
function OnCall({ on, onDone }: { on: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), { w } = useWords()
  return <Card style={{ marginBottom: 10 }}><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><span style={{ fontSize: fs(15), color: T.ink, lineHeight: 1.45 }}><b>{w(on ? 'You are on the last-minute list' : 'Want last-minute shifts?')}</b><br /><span style={{ fontSize: fs(14), color: T.muted }}>{w(on ? 'Open shifts reach you at any hour, and your manager sees you are keen.' : 'Your manager sees you are happy to be asked.')}</span></span><Btn kind={on ? 'plain' : 'soft'} busy={busy} onClick={async () => { setBusy(true); setErr(''); const r = await send('/api/staff/portal/me', 'POST', { do: 'on_call', on: !on }); setBusy(false); if (r.ok) onDone(); else setErr(r.error) }}>{w(on ? 'Take me off' : 'Add me')}</Btn></div>{err && <Note>{err}</Note>}</Card>
}

function Handover({ d, onDone }: { d: HomeData; onDone: () => void }) {
  const { w, day, clock } = useWords(), fresh = d.unread + (d.alerts_new ?? 0), [open, setOpen] = useState(false), [text, setText] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const save = async () => { setBusy(true); setErr(''); const r = await send('/api/staff/portal/messages', 'POST', { handover: true, body: text }); setBusy(false); if (r.ok) { setText(''); setOpen(false); onDone() } else setErr(r.error) }
  return (
    <>
      <Title right={<Link href="/staff/portal/messages" style={link}>{fresh ? <span data-testid="unread-count" data-count={fresh}>{w('Inbox ({n} new)', { n: fresh })}</span> : w('Inbox')}</Link>}>{w('Handover')}</Title>
      <Card>
        {d.handover.map((h, i) => <div key={h.id} style={{ paddingTop: i ? 10 : 0, marginTop: i ? 10 : 0, borderTop: i ? '1px solid ' + T.line : 'none' }}><p style={{ margin: 0, fontSize: fs(15), lineHeight: 1.5, color: T.ink, whiteSpace: 'pre-wrap' }}><Own>{h.body}</Own></p><p style={{ margin: '3px 0 0', fontSize: fs(14), color: T.muted }}><Own>{h.from}</Own>, {day(venueYmd(h.at, d.timezone))}, {clock(venueHm(h.at, d.timezone))}</p></div>)}
        {!d.handover.length && !open && <p style={{ margin: 0, fontSize: fs(15), color: T.muted }}>{w('Nothing left for you by the last shift.')}</p>}
        {open ? <div style={{ marginTop: d.handover.length ? 12 : 0 }}><textarea value={text} onChange={e => setText(e.target.value)} maxLength={1000} rows={3} autoFocus aria-label={w('Handover for the next shift')} placeholder={w('Low on cups. Table 4 wobbles. Fridge man at 2.')} style={{ ...FIELD, resize: 'vertical' }} /><div style={{ display: 'flex', gap: 10, marginTop: 10 }}><Btn style={{ flex: 1 }} disabled={!text.trim()} busy={busy} onClick={() => void save()}>{w('Leave it for the team')}</Btn><Btn kind="plain" onClick={() => setOpen(false)}>{w('Cancel')}</Btn></div></div>
          : <Btn kind="soft" style={{ width: '100%', marginTop: 12 }} onClick={() => setOpen(true)}>{w('Leave a note for the next shift')}</Btn>}
        {err && <Note>{err}</Note>}
      </Card>
    </>
  )
}
