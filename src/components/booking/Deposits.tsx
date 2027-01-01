'use client'
/** MS-BOOK (M198) — the owner's deposit choices, with the very words a guest reads, and the deposit of one booking. */
import { useState } from 'react'
import Link from 'next/link'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import { btn, C, field, toCents } from '@/components/accounts/kit'
import type { DepositMode } from '@/lib/bookings/deposit-rules'

interface Answer {
  settings: { mode: DepositMode; per_person_cents: number; over: number; refund_hours: number; auto_refund: boolean; managers: boolean }; may_change: boolean; owner: boolean; cards: { ok: boolean; why?: string }; guest_reads: string
  deposits: Record<string, { code: string; cents: number; state: 'waiting' | 'paid' | 'void'; used: number; left: number; to_send: number; sent: number; sending: boolean }>
}
const aud = (c: number) => `A$${(c / 100).toFixed(2)}`, URL_ = '/api/bookings/deposits'
const save = (method: string, body: unknown) => saveFetch(URL_, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export function DepositSettings() {
  const { data, error, reload } = useRead<Answer>(URL_, { what: 'booking deposits' })
  if (!data) return <p style={{ color: error ? C.red : C.muted, fontSize: 15 }}>{error ?? 'Loading…'}</p>
  return <Form key={JSON.stringify(data.settings)} d={data} reload={reload} />
}
function Form({ d, reload }: { d: Answer; reload: () => Promise<void> }) {
  const s = d.settings, [mode, setMode] = useState(s.mode), [each, setEach] = useState((s.per_person_cents / 100).toFixed(2)), [over, setOver] = useState(String(s.over)), [hours, setHours] = useState(String(s.refund_hours)), [auto, setAuto] = useState(s.auto_refund), [busy, setBusy] = useState(false)
  const cents = toCents(each), bad = cents === null || cents < 100 || cents > 50_000 || !(Number(over) >= 1 && Number(over) <= 49) || hours === '' || Number(hours) > 336, off = !d.may_change || busy
  const same = mode === s.mode && cents === s.per_person_cents && Number(over) === s.over && Number(hours) === s.refund_hours && auto === s.auto_refund
  const put = async (b: unknown) => { setBusy(true); await save('PATCH', b); setBusy(false); await reload() }
  const row = { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 15, minHeight: 44 } as const, tick = { width: 20, height: 20, flexShrink: 0 }, pick = { ...row, flexWrap: 'nowrap' } as const
  return (
    <div style={{ maxWidth: 640, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <p style={{ fontSize: 15, color: C.muted, margin: 0 }}>A guest pays when they book on your page. The money goes straight to your own Stripe account and comes off their bill at the till.</p>
      {!d.cards.ok && <p role="status" style={{ fontSize: 15, margin: 0, padding: 14, borderRadius: 10, border: `1px solid ${C.line}` }}>Not active yet: no deposit is asked, and guests can book without one. {d.cards.why} <Link href="/pos/settings/payments" style={{ color: C.green }}>Payment settings</Link></p>}
      <fieldset disabled={off} style={{ border: 'none', padding: 0, margin: 0 }}><legend style={{ fontSize: 15, fontWeight: 700 }}>Who pays a deposit?</legend>
        {([['off', 'Nobody'], ['everyone', 'Every booking'], ['groups', 'Only bigger groups']] as const).map(([k, label]) => <label key={k} style={row}><input type="radio" name="deposit-mode" checked={mode === k} onChange={() => setMode(k)} style={tick} /> {label}</label>)}
      </fieldset>
      {mode !== 'off' && <fieldset disabled={off} style={{ border: 'none', padding: 0, margin: 0 }}>
        {mode === 'groups' && <label style={row}>Groups of more than <input inputMode="numeric" value={over} onChange={e => setOver(e.target.value.replace(/\D/g, '').slice(0, 2))} style={{ ...field, width: 70 }} /> people</label>}
        <label style={row}>Each person pays <input inputMode="decimal" value={each} onChange={e => setEach(e.target.value)} style={{ ...field, width: 110 }} /></label>
        <label style={row}>The guest gets it back if they cancel at least <input inputMode="numeric" value={hours} onChange={e => setHours(e.target.value.replace(/\D/g, '').slice(0, 3))} style={{ ...field, width: 80 }} /> hours before</label>
        <label style={pick}><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} style={tick} /> Send it back by itself when they cancel in time. Off: it waits in “Needs you” for you to press.</label>
      </fieldset>}
      {d.may_change ? <div><button type="button" disabled={off || bad || same} style={{ ...btn(true), opacity: off || bad || same ? 0.5 : 1 }} onClick={() => void put({ mode, per_person_cents: cents, over: Number(over), refund_hours: Number(hours), auto_refund: auto })}>{busy ? 'Saving…' : 'Save'}</button></div> : <p style={{ fontSize: 15, color: C.muted, margin: 0 }}>Only the owner can change this, or a manager the owner allows.</p>}
      {s.mode !== 'off' && <div><p style={{ fontSize: 15, fontWeight: 700, margin: '6px 0' }}>What a guest reads before paying{s.mode === 'groups' ? `, for ${s.over + 1} people` : ', for 2 people'}</p><p style={{ fontSize: 15, lineHeight: 1.6, margin: 0, padding: 14, borderRadius: 10, background: C.card }}>{d.guest_reads}</p></div>}
      {d.owner && <label style={pick}><input type="checkbox" checked={s.managers} disabled={busy} onChange={e => void put({ managers: e.target.checked })} style={tick} /> Managers may change this and send deposits back</label>}
    </div>
  )
}

/** In a booking: what was paid, what is left of it, and the button that sends it back. */
export function BookingDeposit({ bookingId, cancelled }: { bookingId: string; cancelled: boolean }) {
  const { data, error, reload } = useRead<Answer>(URL_, { what: 'the deposit' }), [busy, setBusy] = useState(false), d = data?.deposits[bookingId]
  if (error) return <p style={{ fontSize: 14, color: C.muted }}>The deposit could not be checked just now.</p>
  if (!d) return null
  const words = d.state === 'waiting' ? `A deposit of ${aud(d.cents)} has not been paid.` : [`Deposit ${aud(d.cents)} paid. Code ${d.code}.`, d.used > 0 ? `${aud(d.used)} came off the bill.` : '', d.sent > 0 ? `${aud(d.sent)} went back to their card.` : d.sending ? 'It is on its way back. Press again if it does not finish.' : d.to_send > 0 ? 'It is theirs, and has not been sent back yet.' : d.left > 0 && !cancelled ? `${aud(d.left)} can come off the bill at the till.` : d.left > 0 ? `${aud(d.left)} was kept.` : ''].filter(Boolean).join(' ')
  const can = data!.may_change && (d.left > 0 || d.sending)
  return (
    <div style={{ padding: 14, borderRadius: 10, border: `1px solid ${C.line}`, marginBottom: 14 }}>
      <p style={{ fontSize: 15, lineHeight: 1.5, margin: 0 }}>{words}</p>
      {can && <button type="button" disabled={busy} style={{ ...btn(d.to_send > 0), marginTop: 10 }} onClick={async () => { if (!confirm(`Send ${d.sending ? 'the deposit' : aud(d.left)} back to the card that paid?`)) return; setBusy(true); await save('POST', { booking_id: bookingId }); setBusy(false); await reload() }}>{busy ? 'Sending…' : d.sending ? 'Try again' : `Send back ${aud(d.left)}`}</button>}
    </div>
  )
}
