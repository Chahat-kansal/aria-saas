'use client'
/** TEAM-2 — the pieces of the Wallet page. Drawn from data handed in, so each can be tested as it is seen. */
import { useState, type ReactNode } from 'react'
import type { Payslip } from '@/lib/staff/payslip'
import { goalPct, pastWords, toCents, walletSums, type Goal, type WalletView } from '@/lib/staff/wallet'
import { fs, Btn, Card, Failed, FIELD, Label, LinkBtn, money, Note, Own, send, Sheet, T, Title, hoursWords } from './ui'
import { useWords } from './words'

/** The day an instant fell on for the person looking, as a plain date. */
const localDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA')
const small = { fontSize: fs(14), color: T.muted, lineHeight: 1.5, margin: '6px 0 0' } as const
const Line = ({ a, b, bold }: { a: ReactNode; b: ReactNode; bold?: boolean }) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '9px 0', borderTop: '1px solid ' + T.line, fontSize: fs(15), color: T.ink, fontWeight: bold ? 700 : 400 }}><span>{a}</span><span style={{ textAlign: 'end', fontVariantNumeric: 'tabular-nums' }}>{b}</span></div>

export function Earned({ v }: { v: WalletView }) {
  const s = walletSums(v), { w, day } = useWords(), about = (c: number | null) => (c === null ? w('Unknown') : w('about {amount}', { amount: money(c) }))
  return (
    <Card>
      <div style={{ fontSize: fs(14), color: T.muted }}>{w('Earned, not yet paid')}</div>
      <div style={{ fontSize: fs(40), fontWeight: 600, color: T.ink, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>{about(s.earned_cents)}</div>
      {v.earned_cents === null ? <p style={small}>{w('Some of your hours have no pay rate on file. Ask your manager to add your rate.')}</p> : <p style={small}>{w('After estimated tax.')} {v.earned_hours > 0 ? w('{hours} worked since {day}, at your rate with weekend, evening and holiday rates.', { hours: hoursWords(v.earned_hours), day: day(v.period.from) }) : w('No finished hours since your last pay.')}</p>}
      <div style={{ marginTop: 12 }}>
        {v.earned_cents !== null && v.earned_hours > 0 && <><Line a={w('Before tax')} b={money(v.earned_cents)} /><Line a={w('Estimated tax')} b={'−' + money(v.tax_estimate_cents)} /></>}
        {s.to_come_off_cents > 0 && <Line a={w('Early pay you already have')} b={'−' + money(s.to_come_off_cents)} />}
        <Line a={w('Next pay day')} b={v.period.pay_day ? day(v.period.pay_day) : w('Not set by your workplace')} />
        <Line a={w('Next pay, from hours so far')} b={about(s.next_pay_cents)} bold />
      </div>
      <p style={small}>{w('Your payslip is the final figure. Your workplace holds this money until pay day. Aria never holds it.')}</p>
    </Card>
  )
}

export function EarlyPay({ v, onAsk, onStop }: { v: WalletView; onAsk: () => void; onStop: () => void }) {
  const { w, day, known } = useWords(), s = walletSums(v), can = v.on && (v.available_cents ?? 0) >= 100 && !s.stopped_owing_cents
  // A switched-off workplace still shows what a person took before, and still lets them take back their agreement.
  if (!v.on && !v.history.length) return <><Title>{w('Early pay')}</Title><Card><p style={{ margin: 0, fontSize: fs(15), color: T.ink, lineHeight: 1.5 }}>{w('Your workplace has not switched on early pay, so you are paid on pay day as usual.')}</p></Card></>
  return (
    <>
      <Title>{w('Early pay')}</Title>
      <Card>
        {can ? <><div style={{ fontSize: fs(14), color: T.muted }}>{w('You can ask for up to')}</div><div style={{ fontSize: fs(30), fontWeight: 600, color: T.ink, fontVariantNumeric: 'tabular-nums' }}>{money(v.available_cents!)}</div><p style={small}>{known(v.fees)} {w('Your workplace pays it from its own bank, and it comes off your next pay.')}</p><Btn style={{ width: '100%', marginTop: 12 }} onClick={onAsk}>{w('Ask for early pay')}</Btn></>
          : <p style={{ margin: 0, fontSize: fs(15), color: T.ink, lineHeight: 1.5 }}>{s.stopped_owing_cents ? w('You took back your agreement, and {amount} of early pay has not come off a pay. Talk to your manager about it before asking for more.', { amount: money(s.stopped_owing_cents) }) : v.why_not ? known(v.why_not) : w('The amount you could take is under $1.')}</p>}
        {s.can_withdraw && <><p style={{ ...small, marginTop: 14, paddingTop: 12, borderTop: '1px solid ' + T.line }}>{w('You agreed that early pay comes off your next pay. You can take that back at any time.')}</p><Btn kind="plain" style={{ width: '100%', marginTop: 8 }} onClick={onStop}>{w('Take back my agreement')}</Btn></>}
        {v.authorisation.withdrawn_on && !s.stopped_owing_cents && <p style={small}>{w('You took back your last agreement on {day}. Nothing comes off your pay under it.', { day: day(v.authorisation.withdrawn_on) })}</p>}
      </Card>
      {v.history.length > 0 && <Card style={{ marginTop: 10, padding: '4px 16px' }}>{v.history.map((h, i) => (
        <div key={h.id} style={{ padding: '11px 0', borderTop: i ? '1px solid ' + T.line : 'none', fontSize: fs(15), color: T.ink }}><b>{w('{amount}, asked {day}', { amount: money(h.amount_cents), day: day(localDay(h.asked_at), { day: 'numeric', month: 'short' }) })}</b><span style={{ display: 'block', fontSize: fs(14), color: T.muted, lineHeight: 1.45 }}>{known(pastWords(h, !!v.authorisation.withdrawn_on))}</span></div>
      ))}</Card>}
    </>
  )
}

/** Amount, then the agreement word for word for that amount, then their name. The amount cannot change under a signature: editing it goes back a step. */
export function AskSheet({ v, onClose, onDone }: { v: WalletView; onClose: () => void; onDone: (said: string) => void }) {
  const { w, lang } = useWords(), max = v.available_cents ?? 0
  const [text, setText] = useState(''), [deed, setDeed] = useState<{ cents: number; text: string } | null>(null), [name, setName] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const read = async () => {
    const cents = toCents(text); setErr('')
    if (cents === null || cents < 100) { setErr(w('Type an amount of $1 or more.')); return }
    if (cents > max) { setErr(w('The most you can ask for now is {amount}.', { amount: money(max) })); return }
    setBusy(true)
    try {
      const r = await fetch(`/api/staff/early-pay/me?amount_cents=${cents}`, { signal: AbortSignal.timeout(12_000) }), j = await r.json() as WalletView
      if (!r.ok || !j.authorisation?.text || j.authorisation.amount_cents !== cents) throw new Error()
      setDeed({ cents, text: j.authorisation.text })
    } catch { setErr(w('The agreement could not be loaded. Please try again.')) }
    setBusy(false)
  }
  const sign = async () => {
    if (!deed) return
    setBusy(true); setErr('')
    const r = await send('/api/staff/early-pay/me', 'POST', { amount_cents: deed.cents, authorise: true, typed_name: name.trim() }); setBusy(false)
    if (!r.ok) { setErr(r.error); return }
    onDone(r.data.status === 'approved' ? w('{amount} approved. Your workplace pays it from its own bank.', { amount: money(deed.cents) }) : w('Asked for {amount}. Your manager decides.', { amount: money(deed.cents) }))
  }
  return (
    <Sheet title={w('Ask for early pay')} onClose={onClose}>
      {!deed ? <>
        <Label text={w('How much? Up to {amount}', { amount: money(max) })}><input inputMode="decimal" autoComplete="off" value={text} onChange={e => setText(e.target.value.slice(0, 10))} placeholder="$" style={{ ...FIELD, fontSize: fs(22) }} /></Label>
        <Btn kind="soft" style={{ marginTop: 10 }} onClick={() => setText((max / 100).toFixed(2))}>{w('All of it')}</Btn>
        <Btn style={{ width: '100%', marginTop: 14 }} busy={busy} disabled={!text} onClick={() => void read()}>{w('Read the agreement')}</Btn>
      </> : <>
        <p style={small}>{w('Read this before you agree. A copy is kept with your request.')}{lang !== 'en' && <> {w('It is written in English. If any of it is not clear, ask somebody you trust before you sign.')}</>}</p>
        <blockquote dir="ltr" lang="en" translate="no" style={{ margin: '12px 0 0', padding: '12px 14px', background: T.tint, borderRadius: 12, fontSize: fs(15.5), lineHeight: 1.6, color: T.ink }}>{deed.text}</blockquote>
        <Label text={w('Type your full name to agree')}><input autoComplete="name" value={name} onChange={e => setName(e.target.value.slice(0, 80))} style={FIELD} /></Label>
        <Btn style={{ width: '100%', marginTop: 14 }} busy={busy} disabled={name.trim().length < 2} onClick={() => void sign()}>{w('I agree. Ask for {amount}', { amount: money(deed.cents) })}</Btn>
        <Btn kind="plain" style={{ width: '100%', marginTop: 8 }} disabled={busy} onClick={() => { setDeed(null); setName(''); setErr('') }}>{w('Change the amount')}</Btn>
      </>}
      {err && <Note>{err}</Note>}
    </Sheet>
  )
}

export function StopSheet({ v, onClose, onDone }: { v: WalletView; onClose: () => void; onDone: (said: string) => void }) {
  const { w } = useWords(), [busy, setBusy] = useState(false), [err, setErr] = useState(''), out = walletSums(v).to_come_off_cents
  const go = async () => { setBusy(true); setErr(''); const r = await send('/api/staff/early-pay/me/withdraw', 'POST'); setBusy(false); if (r.ok) onDone(w('Your agreement is taken back. Nothing more comes off your pay under it.')); else setErr(r.error) }
  return (
    <Sheet title={w('Take back my agreement')} onClose={onClose}>
      <p style={{ fontSize: fs(15.5), lineHeight: 1.55, color: T.ink, margin: '8px 0 0' }}>{w('From now, nothing more comes off your pay for early pay. Any request that has not been paid yet is cancelled.')}</p>
      {out > 0 && <p style={{ fontSize: fs(15.5), lineHeight: 1.55, color: T.ink, margin: '10px 0 0' }}>{w('You have {amount} that has not come off a pay yet. Talk to your manager about how that is settled.', { amount: money(out) })}</p>}
      <Btn kind="warn" style={{ width: '100%', marginTop: 16 }} busy={busy} onClick={() => void go()}>{w('Take it back')}</Btn>
      {err && <Note>{err}</Note>}
    </Sheet>
  )
}

export function Tips({ v }: { v: WalletView }) {
  const { w, known } = useWords()
  return <><Title>{w('Tips')}</Title><Card><b style={{ fontSize: fs(20), color: T.ink }}>{v.on && v.tips.cents !== null ? money(v.tips.cents) : w('Unknown')}</b><p style={small}>{v.on ? known(v.tips.note) : w('Your share of tips shows here only when your workplace uses early pay in Aria.')}</p></Card></>
}

/** Pay slips and super, from approved pay runs. `slips` null = they could not be read. */
export function Slips({ slips, onTry }: { slips: Payslip[] | null; onTry?: () => void }) {
  const { w, day } = useWords(), last = slips?.[0], on = (d: string) => day(d, { day: 'numeric', month: 'short', year: 'numeric' })
  if (slips === null) return <><Title>{w('Pay slips and super')}</Title><Failed what={w('Your pay slips')} onTry={onTry ?? (() => undefined)} /></>
  return (
    <>
      <Title>{w('Pay slips and super')}</Title>
      <Card>
        {!last ? <p style={{ margin: 0, fontSize: fs(15), color: T.muted, lineHeight: 1.5 }}>{w('No pay slips yet. One appears when your workplace approves a pay run with you in it.')}</p> : <>
          <div style={{ fontSize: fs(14), color: T.muted }}>{w('Last pay slip, {from} to {to}', { from: on(last.period.from), to: on(last.period.to) })}</div>
          <Line a={w('To your bank')} b={money(last.net_cents)} bold />
          <Line a={<>{w('Super')}{last.super.fund && <>, <Own>{last.super.fund}</Own></>}</>} b={money(last.super.cents)} />
          <p style={small}>{w('This is the super on your pay slip. Your fund can tell you when it arrived.')}</p>
        </>}
        <LinkBtn kind="plain" href="/staff/payslips" style={{ width: '100%', marginTop: 12 }}>{w('All my pay slips')}</LinkBtn>
      </Card>
    </>
  )
}

export function GoalCard({ goal, earned, onSave }: { goal: Goal | null; earned: number | null; onSave: (g: Goal | null) => void }) {
  const { w } = useWords(), [edit, setEdit] = useState(false), [what, setWhat] = useState(''), [amount, setAmount] = useState(''), cents = toCents(amount), pct = goal ? goalPct(goal, earned) : null
  return (
    <>
      <Title>{w('Saving for something?')}</Title>
      <Card>
        {goal && !edit ? <>
          <b style={{ fontSize: fs(16), color: T.ink }}><Own>{goal.what}</Own>, {money(goal.cents)}</b>
          <p style={small}>{pct === null ? w('What you have earned is unknown, so there is nothing to compare yet.') : pct === 100 ? w('What you have earned so far is enough to cover it.') : w('What you have earned so far is {n}% of it.', { n: pct })} {w('This is only a comparison. No money is set aside.')}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 10 }}><Btn kind="plain" onClick={() => { setWhat(goal.what); setAmount((goal.cents / 100).toFixed(2)); setEdit(true) }}>{w('Change')}</Btn><Btn kind="plain" onClick={() => onSave(null)}>{w('Remove')}</Btn></div>
        </> : edit ? <>
          <Label text={w('What for?')}><input value={what} onChange={e => setWhat(e.target.value.slice(0, 40))} style={FIELD} /></Label>
          <Label text={w('How much does it cost?')}><input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.slice(0, 10))} placeholder="$" style={FIELD} /></Label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12 }}><Btn disabled={!what.trim() || cents === null} onClick={() => { onSave({ what: what.trim(), cents: cents! }); setEdit(false) }}>{w('Save')}</Btn><Btn kind="plain" onClick={() => setEdit(false)}>{w('Cancel')}</Btn></div>
        </> : <><p style={{ margin: 0, fontSize: fs(15), color: T.ink, lineHeight: 1.5 }}>{w('Name it, and see how far the pay you have earned goes. It stays on this phone.')}</p><Btn kind="soft" style={{ marginTop: 10 }} onClick={() => setEdit(true)}>{w('Add a goal')}</Btn></>}
      </Card>
    </>
  )
}
