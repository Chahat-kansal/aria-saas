'use client'
/**
 * TEAM-1 — the staff app's home. It answers, in this order: am I on the clock, when do I work, what changed, who needs an answer
 * from me, what do I need to know, what will I get. One request (/api/staff/portal/home).
 */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import type { HomeData } from '@/lib/staff/portal-home'
import { askFor } from '@/lib/staff/my-asks'
import { venueDayTime } from '@/lib/ui/venue-time'
import { Clock } from '@/components/staff-app/Clock'
import { MyShift } from '@/components/staff-app/MyShift'
import { FirstDays } from '@/components/staff-app/Papers'
import { InstallCard } from '@/components/staff-app/Install'
import { saysNew } from '@/components/staff-app/new-count'
import { Btn, Card, dayWords, FIELD, hm, hoursWords, Label, money, Note, send, T, Title } from '@/components/staff-app/ui'

const KEEP = 'aria-staff-home'
const link: React.CSSProperties = { color: T.deep, fontSize: 14, fontWeight: 600, padding: '12px 4px', margin: '-12px -4px' }

export default function StaffPortalHome() {
  const [d, setD] = useState<HomeData | null>(null), [state, setState] = useState<'loading' | 'ok' | 'none' | 'failed'>('loading'), [stale, setStale] = useState(false), [said, setSaid] = useState(''), [all, setAll] = useState(false)
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/staff/portal/home')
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
    try { const was = sessionStorage.getItem(KEEP); if (was) { setD(JSON.parse(was) as HomeData); setState('ok') } } catch { /* none */ }
    void load()
    const back = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [load])

  if (state === 'none') return (
    <Card style={{ marginTop: 40, textAlign: 'center' }}>
      <h1 style={{ fontFamily: T.display, fontSize: 24, color: T.ink, margin: 0 }}>Your login isn&apos;t on a team yet</h1>
      <p style={{ fontSize: 15, color: T.muted, lineHeight: 1.5 }}>Ask your manager to send you an invite to this email address.</p>
      <Link href="/staff/login" style={link}>Sign in with another address</Link>
    </Card>
  )
  if (!d) return state === 'failed'
    ? <Card style={{ marginTop: 40 }}><Note>Your page could not be loaded. Check your signal.</Note><Btn style={{ width: '100%', marginTop: 12 }} onClick={() => { setState('loading'); void load() }}>Try again</Btn></Card>
    : <div aria-busy="true" aria-label="Loading" className="animate-pulse">{[70, 130, 170, 110].map((h, i) => <div key={i} style={{ height: h, borderRadius: 18, background: 'rgba(45,82,64,.08)', marginBottom: 14 }} />)}</div>

  // `next` is missing on a copy kept from before this version, until the first fresh answer lands.
  const next = d.shifts.find(s => s.shift_id === (d.next ? d.next.shift_id : d.shifts[0]?.shift_id)), asks = d.asks.filter(a => a.kind !== 'claim'), opens = d.open_asks ?? [], rest = d.shifts.filter(s => s !== next && s.start_time.slice(0, 10) <= d.weeks[0].to), [week, last] = d.weeks
  const forMe = asks.filter(a => !a.mine && a.stage === 'colleague'), waiting = asks.filter(a => a.mine || a.stage === 'owner')
  // The answer to an open shift is said on that shift, below, not twice.
  const free = d.open.filter(o => !opens.some(a => a.shift_id === o.id && a.state === 'waiting')), changed = d.changed.filter(c => !opens.some(o => c.key === 'r' + o.request_id))
  const hour = Number(new Intl.DateTimeFormat('en-AU', { hour: '2-digit', hourCycle: 'h23', timeZone: d.timezone }).format(new Date(d.now)))
  return (
    <div>
      <header style={{ marginBottom: 16 }}>
        <h1 style={{ fontFamily: T.display, fontSize: 29, fontWeight: 600, color: T.ink, margin: 0, lineHeight: 1.15 }}>{hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening'}, {d.me.first}</h1>
        <p style={{ fontSize: 14.5, color: T.muted, margin: '3px 0 0' }}>{dayWords(d.today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </header>
      {stale && <div style={{ marginBottom: 14 }}><Note tone="warn">Showing what loaded last. Reconnect to see changes.</Note></div>}
      {/* TEAM-8 — "when do I work next" is the first thing on the page. On the clock, the clock is: its buttons are what is needed then. */}
      {d.clock.state !== 'out' && <div style={{ marginBottom: 14 }}><Clock d={d} onDone={load} /></div>}
      <section data-testid="next-up" data-case={d.next?.case ?? 'unknown'} aria-label="When you work next">
        {d.next && <h2 style={{ fontSize: 18, fontWeight: 700, color: T.ink, margin: '0 4px 6px', lineHeight: 1.3 }}>{d.next.title}</h2>}
        {next ? <>{d.next?.words && <p style={{ margin: '0 4px 8px', fontSize: 15, color: T.muted, lineHeight: 1.45 }}>{d.next.words}</p>}<MyShift s={next} today={d.today} mates={d.with[next.shift_id]} onDone={load} big ask={askFor(asks, next.shift_id)} /></>
          : <Card><p style={{ margin: 0, fontSize: 15.5, color: T.ink, lineHeight: 1.5 }}>{d.next?.words ?? 'Your shifts show here as soon as the roster is published.'}</p></Card>}
      </section>
      {d.clock.state === 'out' && <div style={{ marginTop: 14 }}><Clock d={d} onDone={load} /></div>}
      <FirstDays />
      <div style={{ marginTop: 14 }}><InstallCard /></div>

      {changed.length > 0 && <><Title>What changed</Title><Card>{changed.map((c, i) => <p key={c.key} style={{ margin: i ? '10px 0 0' : 0, paddingTop: i ? 10 : 0, borderTop: i ? '1px solid ' + T.line : 'none', fontSize: 15, lineHeight: 1.45, color: T.ink }}>{c.text}</p>)}</Card></>}

      <Title right={<Link href="/staff/portal/schedule" style={link}>My roster</Link>}>{rest.length ? 'Also this week' : 'Weeks and months'}</Title>
      {rest.length > 0 && (
        <Card style={{ padding: '4px 16px' }}>
          {rest.map((s, i) => <Link key={s.shift_id} href="/staff/portal/schedule" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', minHeight: 50, textDecoration: 'none', color: T.ink, fontSize: 15, borderTop: i ? '1px solid ' + T.line : 'none' }}><span>{dayWords(s.start_time)}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{hm(s.start_time)}–{hm(s.end_time)}</span><span style={{ color: s.declined_at ? T.red : s.confirmed_by_staff ? T.deep : T.amber, fontSize: 14, minWidth: 74, textAlign: 'right' }}>{s.declined_at ? "Can't" : s.confirmed_by_staff ? '✓ Yes' : 'Confirm'}</span></Link>)}
        </Card>
      )}

      {forMe.length > 0 && <><Title>Someone is asking you</Title>{forMe.map(a => <Ask key={a.id} a={a} onDone={load} />)}</>}
      {waiting.length > 0 && <><Title>Waiting for an answer</Title>{waiting.map(a => <Ask key={a.id} a={a} onDone={load} />)}</>}
      {said && <Note tone="good">{said}</Note>}
      <div id="open-shifts" style={{ scrollMarginTop: 12 }}><Title>Open shifts</Title></div>
      {opens.map(o => <Asked key={o.request_id} o={o} pay={d.open.find(x => x.id === o.shift_id)?.adds_cents} onDone={load} />)}
      {free.slice(0, all ? undefined : 6).map(o => <Open key={o.id} o={o} onDone={m => { setSaid(m); void load() }} />)}
      {free.length > 6 && !all && <Btn kind="plain" style={{ width: '100%', marginBottom: 10 }} onClick={() => setAll(true)}>Show {free.length - 6} more</Btn>}
      {!free.length && <p style={{ margin: '0 4px 10px', fontSize: 15, color: T.muted }}>{opens.length ? 'Nothing else you can take right now.' : 'None you can take right now.'}</p>}<OnCall on={d.on_call} onDone={load} />

      <Handover d={d} onDone={load} />
      {d.notices.length > 0 && <><Title>From your manager</Title>{d.notices.map(n => <Card key={n.id} style={{ marginBottom: 10 }}><b style={{ fontSize: 15.5, color: T.ink }}>{n.title}</b><p style={{ margin: '4px 0 0', fontSize: 15, lineHeight: 1.5, color: T.ink, whiteSpace: 'pre-wrap' }}>{n.body}</p></Card>)}</>}

      {d.papers.length > 0 && <><Title right={<Link href="/staff/portal/documents" style={link}>Add new one</Link>}>Certificates</Title><Card accent={d.papers.some(p => p.expired) ? T.red : '#d79a3f'}>{d.papers.map(p => <p key={p.what} style={{ margin: '2px 0', fontSize: 15, color: p.expired ? T.red : T.ink }}><b>{p.what}</b>: {p.words.toLowerCase()}</p>)}</Card></>}

      <Title right={<Link href="/staff/portal/timesheets" style={link}>Every shift</Link>}>Hours and pay</Title>
      <Card>
        {[{ w: week, name: 'This week so far' }, { w: last, name: 'Last week' }].map(({ w, name }, i) => (
          <div key={name} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline', paddingTop: i ? 12 : 0, marginTop: i ? 12 : 0, borderTop: i ? '1px solid ' + T.line : 'none' }}>
            <div><div style={{ fontSize: 14, color: T.muted }}>{name}</div><div style={{ fontFamily: T.display, fontSize: 25, fontWeight: 600, color: T.ink, fontVariantNumeric: 'lining-nums' }}>{hoursWords(w.hours)}</div></div>
            <div style={{ textAlign: 'right', fontSize: 15, color: T.ink }}>{!w.shifts ? '' : w.pay_cents === null ? <span style={{ color: T.muted, fontSize: 14 }}>Pay unknown: no rate<br />on file. Ask your manager.</span> : <><b style={{ fontSize: 17 }}>about {money(w.pay_cents)}</b><br /><span style={{ fontSize: 13.5, color: T.muted }}>{w.waiting ? `${w.waiting} not approved yet` : 'All approved'}</span></>}</div>
          </div>
        ))}
        {(week.pay_cents !== null || last.pay_cents !== null) && (week.shifts + last.shifts > 0) && <p style={{ fontSize: 13.5, color: T.muted, margin: '12px 0 0', lineHeight: 1.45 }}>Before tax, at your rate with weekend, evening and holiday rates. Your payslip is the final figure.</p>}
      </Card>

      <Title right={<Link href="/staff/portal/leave" style={link}>Ask for leave</Link>}>Leave</Title>
      <Card>
        {d.balances.length ? d.balances.map(b => <p key={b.leave_type} style={{ margin: '3px 0', fontSize: 15, color: T.ink }}><b>{b.remaining_days} days</b> {b.leave_type === 'annual' ? 'annual leave' : b.leave_type === 'sick' ? 'sick and carer’s leave' : b.leave_type}<span style={{ color: T.muted, fontSize: 13.5 }}>, counted from {dayWords(b.as_at)}</span></p>)
          : <p style={{ margin: 0, fontSize: 15, color: T.muted, lineHeight: 1.45 }}>{d.me.employment_type === 'casual' ? 'Casual shifts have no paid leave balance. You can still ask for days off.' : 'Your manager has not added your leave balance yet.'}</p>}
        {d.leave_waiting > 0 && <p style={{ margin: '8px 0 0', fontSize: 14.5, color: T.amber }}>{d.leave_waiting} request{d.leave_waiting > 1 ? 's' : ''} waiting for your manager.</p>}
      </Card>
    </div>
  )
}

function Ask({ a, onDone }: { a: HomeData['asks'][number]; onDone: () => void }) {
  const [busy, setBusy] = useState(''), [err, setErr] = useState('')
  const go = async (answer: string) => { setBusy(answer); setErr(''); const r = await send('/api/staff/portal/requests', 'PATCH', { id: a.id, answer }); setBusy(''); if (r.ok) onDone(); else setErr(r.error) }
  const mine = a.mine || a.stage === 'owner'
  return (
    <Card style={{ marginBottom: 10 }}>
      <p style={{ margin: 0, fontSize: 15.5, lineHeight: 1.45, color: T.ink }}>{a.words}.</p>
      {a.message && <p style={{ margin: '4px 0 0', fontSize: 14.5, color: T.muted }}>“{a.message}”</p>}
      {mine ? <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 6 }}><span style={{ fontSize: 14, color: T.muted }}>Waiting for {a.waiting_for ?? 'an answer'}</span>{a.mine && <Btn kind="plain" style={{ minHeight: 44, fontSize: 14 }} busy={busy === 'withdraw'} onClick={() => void go('withdraw')}>Take it back</Btn>}</div>
        : <div style={{ display: 'flex', gap: 10, marginTop: 12 }}><Btn style={{ flex: 1 }} busy={busy === 'yes'} onClick={() => void go('yes')}>Yes, I can</Btn><Btn kind="plain" style={{ flex: 1 }} busy={busy === 'no'} onClick={() => void go('no')}>Not me</Btn></div>}
      {err && <Note>{err}</Note>}
    </Card>
  )
}

function Open({ o, onDone }: { o: HomeData['open'][number]; onDone: (said: string) => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [ask, setAsk] = useState(false), [why, setWhy] = useState('')
  const go = async () => {
    setBusy(true); setErr('')
    const r = await send('/api/staff/portal/requests', 'POST', { kind: 'claim', shift_id: o.id, message: why || null }); setBusy(false)
    if (!r.ok) { setErr(r.error); return }
    const wait = (r.data.waiting_on as string[] | undefined) ?? []
    onDone(r.data.got_it ? `It’s yours: ${dayWords(o.start)} ${hm(o.start)}–${hm(o.end)}.` : o.auto && wait.length ? `Asked. Your manager decides this one: ${wait.join(', ')}.` : 'Asked. Your manager picks who gets it.')
  }
  return (
    <Card style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div><div style={{ fontSize: 14, color: T.muted }}>{dayWords(o.start)}{o.role ? `, ${o.role}` : ''}</div><div style={{ fontFamily: T.display, fontSize: 22, fontWeight: 600, color: T.ink, fontVariantNumeric: 'lining-nums' }}>{hm(o.start)} – {hm(o.end)}</div><div style={{ fontSize: 14, color: T.deep }}>{o.adds_cents == null ? 'Pay unknown: no rate on file' : `Adds about ${money(o.adds_cents)} before tax`}</div>{o.notes && <div style={{ fontSize: 14, color: T.ink }}>{o.notes}</div>}</div>
        {!ask && <Btn onClick={() => (o.auto ? void go() : setAsk(true))} busy={busy}>I want it</Btn>}
      </div>
      {o.auto && <p style={{ margin: '6px 0 0', fontSize: 14, color: T.deep }}>First to ask who fits gets it.</p>}
      {ask && <><Label text="Anything to tell your manager? (optional)"><input value={why} onChange={e => setWhy(e.target.value.slice(0, 200))} placeholder="I can stay later if you need" style={FIELD} /></Label><Btn style={{ width: '100%', marginTop: 10 }} busy={busy} onClick={() => void go()}>Ask for it</Btn></>}
      {err && <Note>{err}</Note>}
    </Card>
  )
}
/** One I asked for: waiting, got it, or missed out. While it waits it can be taken back. */
function Asked({ o, pay, onDone }: { o: HomeData['open_asks'][number]; pay?: number | null; onDone: () => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const back = async () => { setBusy(true); setErr(''); const r = await send('/api/staff/portal/requests', 'PATCH', { id: o.request_id, answer: 'withdraw' }); setBusy(false); if (r.ok) onDone(); else setErr(r.error) }
  return (
    <Card accent={o.state === 'got' ? T.sage : o.state === 'waiting' ? '#d79a3f' : T.line} style={{ marginBottom: 10 }}>
      <div data-testid="open-ask" data-shift-id={o.shift_id} data-state={o.state} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div><div style={{ fontSize: 14, color: T.muted }}>{dayWords(o.start)}{o.role ? `, ${o.role}` : ''}</div><div style={{ fontSize: 18, fontWeight: 600, color: T.ink, fontVariantNumeric: 'tabular-nums' }}>{hm(o.start)} – {hm(o.end)}</div><div style={{ fontSize: 15, fontWeight: 600, color: o.state === 'got' ? T.deep : o.state === 'waiting' ? T.amber : T.ink }}>{o.state === 'got' ? '✓ ' : ''}{o.words}</div>{o.state === 'waiting' && pay != null && <div style={{ fontSize: 14, color: T.muted }}>Adds about {money(pay)} before tax</div>}</div>
        {o.state === 'waiting' && <Btn kind="plain" style={{ minHeight: 44, fontSize: 14 }} busy={busy} onClick={() => void back()}>Take it back</Btn>}
      </div>
      {err && <Note>{err}</Note>}
    </Card>
  )
}
/** Last-minute shifts: a person can say they are happy to hear about them at any hour. Their own choice, off unless they turn it on. */
function OnCall({ on, onDone }: { on: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  return <Card style={{ marginBottom: 10 }}><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}><span style={{ fontSize: 15, color: T.ink, lineHeight: 1.45 }}><b>{on ? 'You are on the last-minute list' : 'Want last-minute shifts?'}</b><br /><span style={{ fontSize: 14, color: T.muted }}>{on ? 'Open shifts reach you at any hour, and your manager sees you are keen.' : 'Your manager sees you are happy to be asked.'}</span></span><Btn kind={on ? 'plain' : 'soft'} busy={busy} onClick={async () => { setBusy(true); setErr(''); const r = await send('/api/staff/portal/me', 'POST', { do: 'on_call', on: !on }); setBusy(false); if (r.ok) onDone(); else setErr(r.error) }}>{on ? 'Take me off' : 'Add me'}</Btn></div>{err && <Note>{err}</Note>}</Card>
}

function Handover({ d, onDone }: { d: HomeData; onDone: () => void }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const save = async () => { setBusy(true); setErr(''); const r = await send('/api/staff/portal/messages', 'POST', { handover: true, body: text }); setBusy(false); if (r.ok) { setText(''); setOpen(false); onDone() } else setErr(r.error) }
  return (
    <>
      <Title right={<Link href="/staff/portal/messages" style={link}>{d.unread + (d.alerts_new ?? 0) ? `Inbox (${d.unread + (d.alerts_new ?? 0)} new)` : 'Inbox'}</Link>}>Handover</Title>
      <Card>
        {d.handover.map((h, i) => <div key={h.id} style={{ paddingTop: i ? 10 : 0, marginTop: i ? 10 : 0, borderTop: i ? '1px solid ' + T.line : 'none' }}><p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: T.ink, whiteSpace: 'pre-wrap' }}>{h.body}</p><p style={{ margin: '3px 0 0', fontSize: 13.5, color: T.muted }}>{h.from}, {venueDayTime(h.at, d.timezone)}</p></div>)}
        {!d.handover.length && !open && <p style={{ margin: 0, fontSize: 15, color: T.muted }}>Nothing left for you by the last shift.</p>}
        {open ? <div style={{ marginTop: d.handover.length ? 12 : 0 }}><textarea value={text} onChange={e => setText(e.target.value)} maxLength={1000} rows={3} autoFocus aria-label="Handover for the next shift" placeholder="Low on oat milk. Table 4 wobbles. Fridge man at 2." style={{ ...FIELD, resize: 'vertical' }} /><div style={{ display: 'flex', gap: 10, marginTop: 10 }}><Btn style={{ flex: 1 }} disabled={!text.trim()} busy={busy} onClick={() => void save()}>Leave it for the team</Btn><Btn kind="plain" onClick={() => setOpen(false)}>Cancel</Btn></div></div>
          : <Btn kind="soft" style={{ width: '100%', marginTop: 12 }} onClick={() => setOpen(true)}>Leave a note for the next shift</Btn>}
        {err && <Note>{err}</Note>}
      </Card>
    </>
  )
}
