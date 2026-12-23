'use client'
/** TEAM-2 — the pieces of the Wallet page. Drawn from data handed in, so each can be tested as it is seen. */
import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { formatAuDate } from '@/lib/date-au'
import type { Payslip } from '@/lib/staff/payslip'
import { goalPct, pastWords, toCents, walletSums, type Goal, type WalletView } from '@/lib/staff/wallet'
import { Btn, Card, dayWords, FIELD, Label, money, Note, send, Sheet, T, Title, hoursWords } from './ui'

const small = { fontSize: 14, color: T.muted, lineHeight: 1.5, margin: '6px 0 0' } as const
const Line = ({ a, b, bold }: { a: ReactNode; b: ReactNode; bold?: boolean }) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '9px 0', borderTop: '1px solid ' + T.line, fontSize: 15, color: T.ink, fontWeight: bold ? 700 : 400 }}><span>{a}</span><span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{b}</span></div>

export function Earned({ v }: { v: WalletView }) {
  const s = walletSums(v)
  return (
    <Card>
      <div style={{ fontSize: 14, color: T.muted }}>Earned, not yet paid</div>
      <div style={{ fontFamily: T.display, fontSize: 40, fontWeight: 600, color: T.ink, lineHeight: 1.15, fontVariantNumeric: 'lining-nums' }}>{s.earned_cents === null ? 'Unknown' : `about ${money(s.earned_cents)}`}</div>
      {v.earned_cents === null ? <p style={small}>Some of your hours have no pay rate on file. Ask your manager to add your rate.</p> : <p style={small}>After estimated tax. {v.earned_hours > 0 ? `${hoursWords(v.earned_hours)} worked since ${dayWords(v.period.from)}, at your rate with weekend, evening and holiday rates.` : 'No finished hours since your last pay.'}</p>}
      <div style={{ marginTop: 12 }}>
        {v.earned_cents !== null && v.earned_hours > 0 && <><Line a="Before tax" b={money(v.earned_cents)} /><Line a="Estimated tax" b={'−' + money(v.tax_estimate_cents)} /></>}
        {s.to_come_off_cents > 0 && <Line a="Early pay you already have" b={'−' + money(s.to_come_off_cents)} />}
        <Line a="Next pay day" b={v.period.pay_day ? dayWords(v.period.pay_day) : 'Not set by your workplace'} />
        <Line a="Next pay, from hours so far" b={s.next_pay_cents === null ? 'Unknown' : 'about ' + money(s.next_pay_cents)} bold />
      </div>
      <p style={small}>Your payslip is the final figure. Your workplace holds this money until pay day. Aria never holds it.</p>
    </Card>
  )
}

export function EarlyPay({ v, onAsk, onStop }: { v: WalletView; onAsk: () => void; onStop: () => void }) {
  const s = walletSums(v), can = v.on && (v.available_cents ?? 0) >= 100 && !s.stopped_owing_cents
  // A switched-off workplace still shows what a person took before, and still lets them take back their agreement.
  if (!v.on && !v.history.length) return <><Title>Early pay</Title><Card><p style={{ margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 }}>Your workplace has not switched on early pay, so you are paid on pay day as usual.</p></Card></>
  return (
    <>
      <Title>Early pay</Title>
      <Card>
        {can ? <><div style={{ fontSize: 14, color: T.muted }}>You can ask for up to</div><div style={{ fontFamily: T.display, fontSize: 30, fontWeight: 600, color: T.ink, fontVariantNumeric: 'lining-nums' }}>{money(v.available_cents!)}</div><p style={small}>{v.fees} Your workplace pays it from its own bank, and it comes off your next pay.</p><Btn style={{ width: '100%', marginTop: 12 }} onClick={onAsk}>Ask for early pay</Btn></>
          : <p style={{ margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 }}>{s.stopped_owing_cents ? `You took back your agreement, and ${money(s.stopped_owing_cents)} of early pay has not come off a pay. Talk to your manager about it before asking for more.` : v.why_not ?? 'The amount you could take is under $1.'}</p>}
        {s.can_withdraw && <><p style={{ ...small, marginTop: 14, paddingTop: 12, borderTop: '1px solid ' + T.line }}>You agreed that early pay comes off your next pay. You can take that back at any time.</p><Btn kind="plain" style={{ width: '100%', marginTop: 8 }} onClick={onStop}>Take back my agreement</Btn></>}
        {v.authorisation.withdrawn_on && !s.stopped_owing_cents && <p style={small}>You took back your last agreement on {dayWords(v.authorisation.withdrawn_on)}. Nothing comes off your pay under it.</p>}
      </Card>
      {v.history.length > 0 && <Card style={{ marginTop: 10, padding: '4px 16px' }}>{v.history.map((h, i) => (
        <div key={h.id} style={{ padding: '11px 0', borderTop: i ? '1px solid ' + T.line : 'none', fontSize: 15, color: T.ink }}><b>{money(h.amount_cents)}</b>, asked {new Date(h.asked_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}<span style={{ display: 'block', fontSize: 14, color: T.muted, lineHeight: 1.45 }}>{pastWords(h, !!v.authorisation.withdrawn_on)}</span></div>
      ))}</Card>}
    </>
  )
}

/** Amount, then the agreement word for word for that amount, then their name. The amount cannot change under a signature: editing it goes back a step. */
export function AskSheet({ v, onClose, onDone }: { v: WalletView; onClose: () => void; onDone: (said: string) => void }) {
  const max = v.available_cents ?? 0
  const [text, setText] = useState(''), [deed, setDeed] = useState<{ cents: number; text: string } | null>(null), [name, setName] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const read = async () => {
    const cents = toCents(text); setErr('')
    if (cents === null || cents < 100) { setErr('Type an amount of $1 or more.'); return }
    if (cents > max) { setErr(`The most you can ask for now is ${money(max)}.`); return }
    setBusy(true)
    try {
      const r = await fetch(`/api/staff/early-pay/me?amount_cents=${cents}`), j = await r.json() as WalletView
      if (!r.ok || !j.authorisation?.text || j.authorisation.amount_cents !== cents) throw new Error()
      setDeed({ cents, text: j.authorisation.text })
    } catch { setErr('The agreement could not be loaded. Please try again.') }
    setBusy(false)
  }
  const sign = async () => {
    if (!deed) return
    setBusy(true); setErr('')
    const r = await send('/api/staff/early-pay/me', 'POST', { amount_cents: deed.cents, authorise: true, typed_name: name.trim() }); setBusy(false)
    if (!r.ok) { setErr(r.error); return }
    onDone(r.data.status === 'approved' ? `${money(deed.cents)} approved. Your workplace pays it from its own bank.` : `Asked for ${money(deed.cents)}. Your manager decides.`)
  }
  return (
    <Sheet title="Ask for early pay" onClose={onClose}>
      {!deed ? <>
        <Label text={`How much? Up to ${money(max)}`}><input inputMode="decimal" autoComplete="off" value={text} onChange={e => setText(e.target.value.slice(0, 10))} placeholder="$" style={{ ...FIELD, fontSize: 22 }} /></Label>
        <Btn kind="soft" style={{ marginTop: 10 }} onClick={() => setText((max / 100).toFixed(2))}>All of it</Btn>
        <Btn style={{ width: '100%', marginTop: 14 }} busy={busy} disabled={!text} onClick={() => void read()}>Read the agreement</Btn>
      </> : <>
        <p style={small}>Read this before you agree. A copy is kept with your request.</p>
        <blockquote style={{ margin: '12px 0 0', padding: '12px 14px', background: T.tint, borderRadius: 12, fontSize: 15.5, lineHeight: 1.6, color: T.ink }}>{deed.text}</blockquote>
        <Label text="Type your full name to agree"><input autoComplete="name" value={name} onChange={e => setName(e.target.value.slice(0, 80))} style={FIELD} /></Label>
        <Btn style={{ width: '100%', marginTop: 14 }} busy={busy} disabled={name.trim().length < 2} onClick={() => void sign()}>I agree. Ask for {money(deed.cents)}</Btn>
        <Btn kind="plain" style={{ width: '100%', marginTop: 8 }} disabled={busy} onClick={() => { setDeed(null); setName(''); setErr('') }}>Change the amount</Btn>
      </>}
      {err && <Note>{err}</Note>}
    </Sheet>
  )
}

export function StopSheet({ v, onClose, onDone }: { v: WalletView; onClose: () => void; onDone: (said: string) => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), out = walletSums(v).to_come_off_cents
  const go = async () => { setBusy(true); setErr(''); const r = await send('/api/staff/early-pay/me/withdraw', 'POST'); setBusy(false); if (r.ok) onDone('Your agreement is taken back. Nothing more comes off your pay under it.'); else setErr(r.error) }
  return (
    <Sheet title="Take back my agreement" onClose={onClose}>
      <p style={{ fontSize: 15.5, lineHeight: 1.55, color: T.ink, margin: '8px 0 0' }}>From now, nothing more comes off your pay for early pay. Any request that has not been paid yet is cancelled.</p>
      {out > 0 && <p style={{ fontSize: 15.5, lineHeight: 1.55, color: T.ink, margin: '10px 0 0' }}>You have {money(out)} that has not come off a pay yet. Talk to your manager about how that is settled.</p>}
      <Btn kind="warn" style={{ width: '100%', marginTop: 16 }} busy={busy} onClick={() => void go()}>Take it back</Btn>
      {err && <Note>{err}</Note>}
    </Sheet>
  )
}

export function Tips({ v }: { v: WalletView }) {
  return <><Title>Tips</Title><Card><b style={{ fontSize: 20, color: T.ink }}>{v.on && v.tips.cents !== null ? money(v.tips.cents) : 'Unknown'}</b><p style={small}>{v.on ? v.tips.note : 'Your share of tips shows here only when your workplace uses early pay in Aria.'}</p></Card></>
}

/** Pay slips and super, from approved pay runs. `slips` null = they could not be read. */
export function Slips({ slips }: { slips: Payslip[] | null }) {
  const last = slips?.[0]
  return (
    <>
      <Title>Pay slips and super</Title>
      <Card>
        {slips === null ? <p style={{ margin: 0, fontSize: 15, color: T.ink }}>Your pay slips could not be loaded.</p> : !last ? <p style={{ margin: 0, fontSize: 15, color: T.muted, lineHeight: 1.5 }}>No pay slips yet. One appears when your workplace approves a pay run with you in it.</p> : <>
          <div style={{ fontSize: 14, color: T.muted }}>Last pay slip, {formatAuDate(last.period.from)} to {formatAuDate(last.period.to)}</div>
          <Line a="To your bank" b={money(last.net_cents)} bold />
          <Line a={`Super${last.super.fund ? `, ${last.super.fund}` : ''}`} b={money(last.super.cents)} />
          <p style={small}>This is the super on your pay slip. Your fund can tell you when it arrived.</p>
        </>}
        <Link href="/staff/payslips" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, marginTop: 12, borderRadius: 13, border: '1px solid #cfd9d3', color: T.ink, fontSize: 15, fontWeight: 600, textDecoration: 'none' }}>All my pay slips</Link>
      </Card>
    </>
  )
}

export function GoalCard({ goal, earned, onSave }: { goal: Goal | null; earned: number | null; onSave: (g: Goal | null) => void }) {
  const [edit, setEdit] = useState(false), [what, setWhat] = useState(''), [amount, setAmount] = useState(''), cents = toCents(amount), pct = goal ? goalPct(goal, earned) : null
  return (
    <>
      <Title>Saving for something?</Title>
      <Card>
        {goal && !edit ? <>
          <b style={{ fontSize: 16, color: T.ink }}>{goal.what}, {money(goal.cents)}</b>
          <p style={small}>{pct === null ? 'What you have earned is unknown, so there is nothing to compare yet.' : `What you have earned so far is ${pct === 100 ? 'enough to cover it' : `${pct}% of it`}.`} This is only a comparison. No money is set aside.</p>
          <div style={{ display: 'flex', gap: 10, marginTop: 10 }}><Btn kind="plain" onClick={() => { setWhat(goal.what); setAmount((goal.cents / 100).toFixed(2)); setEdit(true) }}>Change</Btn><Btn kind="plain" onClick={() => onSave(null)}>Remove</Btn></div>
        </> : edit ? <>
          <Label text="What for?"><input value={what} onChange={e => setWhat(e.target.value.slice(0, 40))} style={FIELD} /></Label>
          <Label text="How much does it cost?"><input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.slice(0, 10))} placeholder="$" style={FIELD} /></Label>
          <div style={{ display: 'flex', gap: 10, marginTop: 12 }}><Btn disabled={!what.trim() || cents === null} onClick={() => { onSave({ what: what.trim(), cents: cents! }); setEdit(false) }}>Save</Btn><Btn kind="plain" onClick={() => setEdit(false)}>Cancel</Btn></div>
        </> : <><p style={{ margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 }}>Name it, and see how far the pay you have earned goes. It stays on this phone.</p><Btn kind="soft" style={{ marginTop: 10 }} onClick={() => setEdit(true)}>Add a goal</Btn></>}
      </Card>
    </>
  )
}
