'use client'
import { useCallback, useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import type { GuestView } from '@/lib/bookings/deposit-pay'
import { clock } from '@/lib/bookings/waitlist-rules'
import { BG, FB, fmtDateInTz, glassCard, h1Style, INK, INK_MUTED, pillOutline, pillPrimary, RED } from './tokens'

interface B { booking_date: string; booking_time: string | null; party_size: number | null; businesses: { name: string; booking_link_slug: string | null; timezone: string | null } | null }
export function DepositReturn({ token, sent }: { token: string; sent: boolean }) {
  const [b, setB] = useState<B | null | undefined>(undefined), [d, setD] = useState<GuestView | null>(null), [bad, setBad] = useState(''), [busy, setBusy] = useState(false), [gone, setGone] = useState(false)
  const load = useCallback(async () => {
    const r = await saveFetch('/api/bookings/public?token=' + encodeURIComponent(token), { inline: true }); if (r.status === 404) { setB(null); return }
    const x = r.ok ? await r.json() as { booking: B; deposit?: GuestView } : null; if (!x?.deposit) { setBad('We could not check your deposit just now. Please look again in a minute.'); return }
    setBad(''); setB(x.booking); setD(x.deposit)
  }, [token])
  const waiting = d?.state === 'waiting'
  useEffect(() => { void load() }, [load])
  useEffect(() => { if (!sent || !waiting) return; const t = setInterval(() => void load(), 4000); return () => clearInterval(t) }, [sent, waiting, load])
  async function pay() {
    setBusy(true); const r = await saveFetch('/api/public/booking-deposit', { method: 'POST', inline: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) }), x = await r.json().catch(() => ({})) as { url?: string; error?: string }
    if (x.url) { window.location.assign(x.url); return } setBusy(false); setBad(x.error ?? 'The payment could not start. Nothing was charged. Please try again.')
  }
  async function leave() {
    setBusy(true); setBad(''); const r = await saveFetch('/api/public/booking-deposit', { method: 'POST', inline: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, give_up: true }) }), x = await r.json().catch(() => ({})) as { error?: string }
    setBusy(false); if (r.ok) setGone(true); else setBad(x.error ?? 'That did not go through. Please try again.'); await load()
  }
  const shop = b?.businesses, p = { fontSize: 16, lineHeight: 1.6, margin: '0 0 14px' } as const, got = d ? `A$${(d.cents / 100).toFixed(2)}` : ''
  return (
    <main style={{ minHeight: '100dvh', background: BG, color: INK, fontFamily: FB, padding: '40px 16px' }}><div style={{ maxWidth: 440, margin: '0 auto' }}>
      {b === null ? <p style={p}>This booking was not found. Please ask the venue.</p> : !b || !d ? <p style={{ ...p, textAlign: 'center', color: INK_MUTED }}>{bad || 'Loading…'}</p> : <>
        <h1 style={{ ...h1Style, marginBottom: 6 }}>{shop?.name}</h1>
        <p style={{ textAlign: 'center', fontSize: 15, color: INK_MUTED, margin: '0 0 20px' }}>{fmtDateInTz(b.booking_date, shop?.timezone || 'Australia/Sydney')}{b.booking_time ? ` at ${clock(b.booking_time)}` : ''}, {b.party_size} {b.party_size === 1 ? 'person' : 'people'}</p>
        <div aria-live="polite" style={{ ...glassCard, padding: 20 }}>
          {d.state === 'waiting' && sent && <p style={{ ...p, margin: 0 }}>Thank you. Your bank is confirming the payment, and your booking is confirmed when it has. This page will say so in a minute or two.</p>}
          {d.state === 'waiting' && !sent && <><p style={{ ...p, fontWeight: 700 }}>Your booking is not confirmed yet</p><p style={{ ...p, fontSize: 15 }}>The table is held for half an hour while you pay. {d.rule}</p><button type="button" disabled={busy} onClick={() => void pay()} style={{ ...pillPrimary, width: '100%', height: 50 }}>{busy ? 'Opening payment…' : `Pay ${got}`}</button><button type="button" disabled={busy} onClick={() => void leave()} style={{ ...pillOutline, width: '100%', height: 46, marginTop: 10 }}>I do not want this booking</button></>}
          {d.state === 'paid' && <><p style={{ ...p, fontSize: 20, fontWeight: 700 }}>Your booking is confirmed</p><p style={{ ...p, margin: 0 }}>Your {got} deposit has arrived and comes off your bill. {d.rule.split('. ').slice(1).join('. ')}</p></>}
          {d.state === 'ended' && gone && <p style={{ ...p, margin: 0 }}>Done. The table is free again, and nothing was charged.</p>}
          {d.state === 'ended' && !gone && <p style={{ ...p, margin: 0 }}>The time to pay ran out, so the table was given back. If you have paid and see this, the venue will send it back or call you.</p>}
          {['owed', 'sending', 'sent', 'kept'].includes(d.state) && <p style={{ ...p, margin: 0 }}>{d.state === 'sent' ? `The booking is off, and your ${got} deposit has been sent back to your card.` : d.state === 'kept' ? `The booking is off. The venue kept the ${got} deposit, as the terms said.` : `The booking is off. Your ${got} deposit will go back to your card.`}</p>}
          {['paid', 'ended'].includes(d.state) && shop?.booking_link_slug && <p style={{ ...p, margin: '14px 0 0' }}><a style={{ color: INK, fontWeight: 700 }} href={d.state === 'paid' ? `/book/${shop.booking_link_slug}/manage?token=${token}` : `/book/${shop.booking_link_slug}`}>{d.state === 'paid' ? 'See or change your booking' : 'Book again'}</a></p>}
        </div>
        {bad && <p role="alert" style={{ color: RED, fontSize: 15, marginTop: 14 }}>{bad}</p>}
      </>}
    </div></main>
  )
}
