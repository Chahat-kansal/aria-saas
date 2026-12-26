'use client'
/** TEAM-8 — an open shift, before and after I ask for it. One place says it: to take, waiting, got it, missed out. My own pay for it, never anybody else's. */
import { useState, type ReactNode } from 'react'
import type { HomeData } from '@/lib/staff/portal-home'
import { Btn, Card, FIELD, fs, Label, money, Note, Own, send, T } from './ui'
import { useWords } from './words'

const URL = '/api/staff/portal/requests'
/** What the four states are called where a check or a screen reader looks. */
const STATE = { waiting: 'asked', got: 'got', missed: 'missed' } as const
function Shell({ start, end, role, pay, right, children }: { start: string; end: string; role: string | null; pay?: ReactNode; right?: ReactNode; children?: ReactNode }) {
  const { day, times } = useWords()
  return <>
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
      <div style={{ flex: '1 1 10rem', minWidth: 0 }}><div style={{ fontSize: fs(14.5), color: T.ink }}>{day(start, { weekday: 'long', day: 'numeric', month: 'short' })}{role ? <>, <Own>{role}</Own></> : ''}</div><div dir="ltr" style={{ fontSize: fs(18), fontWeight: 700, color: T.ink, fontVariantNumeric: 'tabular-nums' }}>{times(start, end)}</div>{pay}</div>{right}
    </div>{children}
  </>
}
function Pay({ cents }: { cents: number | null | undefined }) {
  const { w } = useWords()
  return <div style={{ fontSize: fs(14.5), color: cents == null ? T.muted : T.deep }}>{cents == null ? w('Pay unknown: no rate on file') : w('Adds about {amount} before tax', { amount: money(cents) })}</div>
}

export function OpenShift({ o, onDone }: { o: HomeData['open'][number]; onDone: (said: string) => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [ask, setAsk] = useState(false), [why, setWhy] = useState(''), { w, day, times } = useWords()
  const go = async () => {
    setBusy(true); setErr('')
    const r = await send(URL, 'POST', { kind: 'claim', shift_id: o.id, message: why || null }); setBusy(false)
    if (!r.ok) { setErr(r.error); return }
    const wait = (r.data.waiting_on as string[] | undefined) ?? []
    onDone(r.data.got_it ? w('It’s yours: {shift}.', { shift: `${day(o.start)}, ${times(o.start, o.end)}` }) : o.auto && wait.length ? w('Asked. Your manager decides this one: {why}.', { why: wait.join(', ') }) : w('Asked. Your manager picks who gets it.'))
  }
  return (
    <Card style={{ marginBottom: 10 }}><div data-testid="open-shift" data-shift-id={o.id} data-state="open" data-pay-cents={o.adds_cents ?? undefined}>
      <Shell start={o.start} end={o.end} role={o.role} pay={<><Pay cents={o.adds_cents} />{o.notes && <div style={{ fontSize: fs(14.5), color: T.ink }}><Own>{o.notes}</Own></div>}</>} right={!ask && <Btn data-testid="open-ask" onClick={() => (o.auto ? void go() : setAsk(true))} busy={busy}>{w('I want it')}</Btn>}>
        {o.auto && <p style={{ margin: '6px 0 0', fontSize: fs(14.5), color: T.deep }}>{w('First to ask who fits gets it.')}</p>}
        {ask && <><Label text={w('Anything to tell your manager? (optional)')}><input value={why} onChange={e => setWhy(e.target.value.slice(0, 200))} placeholder={w('I can stay later if you need')} style={FIELD} /></Label><Btn data-testid="open-ask-send" style={{ width: '100%', marginTop: 10 }} busy={busy} onClick={() => void go()}>{w('Ask for it')}</Btn></>}
      </Shell>
      {err && <Note>{err}</Note>}
    </div></Card>
  )
}
/** One I asked for: waiting, got it, or missed out. While it waits it can be taken back. */
export function Got({ o, pay, onDone }: { o: HomeData['open_asks'][number]; pay?: number | null; onDone: () => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), { w, known } = useWords()
  const back = async () => { setBusy(true); setErr(''); const r = await send(URL, 'PATCH', { id: o.request_id, answer: 'withdraw' }); setBusy(false); if (r.ok) onDone(); else setErr(r.error) }
  return (
    <Card style={{ marginBottom: 10 }}><div data-testid="open-shift" data-shift-id={o.shift_id} data-state={STATE[o.state]} data-pay-cents={pay ?? undefined}>
      <Shell start={o.start} end={o.end} role={o.role} pay={<><div style={{ fontSize: fs(15), fontWeight: 600, color: o.state === 'got' ? T.deep : o.state === 'waiting' ? T.amber : T.ink }}>{o.state === 'got' ? '✓ ' : o.state === 'missed' ? '✕ ' : '… '}{known(o.words)}</div>{o.state === 'waiting' && <Pay cents={pay} />}</>} right={o.state === 'waiting' && <Btn data-testid="open-take-back" kind="plain" busy={busy} onClick={() => void back()}>{w('Take it back')}</Btn>} />
      {err && <Note>{err}</Note>}
    </div></Card>
  )
}
