'use client'
/** TEAM-8 — an open shift, before and after I ask for it. One place says it: to take, waiting, got it, missed out. My own pay for it, never anybody else's. */
import { useState, type ReactNode } from 'react'
import type { HomeData } from '@/lib/staff/portal-home'
import { timesOf } from '@/lib/staff/dayline'
import { Btn, Card, dayWords, FIELD, fs, Label, money, Note, send, T } from './ui'

const URL = '/api/staff/portal/requests'
/** What the four states are called where a check or a screen reader looks. */
const STATE = { waiting: 'asked', got: 'got', missed: 'missed' } as const
function Shell({ start, end, role, pay, right, children }: { start: string; end: string; role: string | null; pay?: ReactNode; right?: ReactNode; children?: ReactNode }) {
  return <>
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
      <div style={{ flex: '1 1 10rem', minWidth: 0 }}><div style={{ fontSize: fs(14.5), color: T.ink }}>{dayWords(start, { weekday: 'long', day: 'numeric', month: 'short' })}{role ? <>, <span translate="no">{role}</span></> : ''}</div><div dir="ltr" style={{ fontSize: fs(18), fontWeight: 700, color: T.ink, fontVariantNumeric: 'tabular-nums' }}>{timesOf({ start_time: start, end_time: end })}</div>{pay}</div>{right}
    </div>{children}
  </>
}
const Pay = ({ cents }: { cents: number | null | undefined }) => <div style={{ fontSize: fs(14.5), color: cents == null ? T.muted : T.deep }}>{cents == null ? 'Pay unknown: no rate on file' : `Adds about ${money(cents)} before tax`}</div>

export function OpenShift({ o, onDone }: { o: HomeData['open'][number]; onDone: (said: string) => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [ask, setAsk] = useState(false), [why, setWhy] = useState('')
  const go = async () => {
    setBusy(true); setErr('')
    const r = await send(URL, 'POST', { kind: 'claim', shift_id: o.id, message: why || null }); setBusy(false)
    if (!r.ok) { setErr(r.error); return }
    const wait = (r.data.waiting_on as string[] | undefined) ?? []
    onDone(r.data.got_it ? `It’s yours: ${dayWords(o.start)}, ${timesOf({ start_time: o.start, end_time: o.end })}.` : o.auto && wait.length ? `Asked. Your manager decides this one: ${wait.join(', ')}.` : 'Asked. Your manager picks who gets it.')
  }
  return (
    <Card style={{ marginBottom: 10 }}><div data-testid="open-shift" data-shift-id={o.id} data-state="open" data-pay-cents={o.adds_cents ?? undefined}>
      <Shell start={o.start} end={o.end} role={o.role} pay={<><Pay cents={o.adds_cents} />{o.notes && <div style={{ fontSize: fs(14.5), color: T.ink }}>{o.notes}</div>}</>} right={!ask && <Btn data-testid="open-ask" onClick={() => (o.auto ? void go() : setAsk(true))} busy={busy}>I want it</Btn>}>
        {o.auto && <p style={{ margin: '6px 0 0', fontSize: fs(14.5), color: T.deep }}>First to ask who fits gets it.</p>}
        {ask && <><Label text="Anything to tell your manager? (optional)"><input value={why} onChange={e => setWhy(e.target.value.slice(0, 200))} placeholder="I can stay later if you need" style={FIELD} /></Label><Btn data-testid="open-ask-send" style={{ width: '100%', marginTop: 10 }} busy={busy} onClick={() => void go()}>Ask for it</Btn></>}
      </Shell>
      {err && <Note>{err}</Note>}
    </div></Card>
  )
}
/** One I asked for: waiting, got it, or missed out. While it waits it can be taken back. */
export function Got({ o, pay, onDone }: { o: HomeData['open_asks'][number]; pay?: number | null; onDone: () => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const back = async () => { setBusy(true); setErr(''); const r = await send(URL, 'PATCH', { id: o.request_id, answer: 'withdraw' }); setBusy(false); if (r.ok) onDone(); else setErr(r.error) }
  return (
    <Card style={{ marginBottom: 10 }}><div data-testid="open-shift" data-shift-id={o.shift_id} data-state={STATE[o.state]} data-pay-cents={pay ?? undefined}>
      <Shell start={o.start} end={o.end} role={o.role} pay={<><div style={{ fontSize: fs(15), fontWeight: 600, color: o.state === 'got' ? T.deep : o.state === 'waiting' ? T.amber : T.ink }}>{o.state === 'got' ? '✓ ' : o.state === 'missed' ? '✕ ' : '… '}{o.words}</div>{o.state === 'waiting' && <Pay cents={pay} />}</>} right={o.state === 'waiting' && <Btn data-testid="open-take-back" kind="plain" busy={busy} onClick={() => void back()}>Take it back</Btn>} />
      {err && <Note>{err}</Note>}
    </div></Card>
  )
}
