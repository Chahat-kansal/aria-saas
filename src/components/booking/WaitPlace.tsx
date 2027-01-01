'use client'
import { useCallback, useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import type { GuestWait } from '@/lib/bookings/waitlist'
import { clock, shortDay } from '@/lib/bookings/waitlist-rules'
import { BG, FB, glassCard, h1Style, INK, INK_MUTED, pillOutline, pillPrimary, RED } from './tokens'

const OVER: Record<string, string> = { lapsed: 'The time to answer is over, so the table was offered to the next person.', declined: 'You said no to this table. Thank you for telling us.', left: 'You have left the waitlist.', seated: 'You have been seated. Enjoy.' }
export function WaitPlace({ token }: { token: string }) {
  const [w, setW] = useState<GuestWait | null | undefined>(undefined), [bad, setBad] = useState(''), [busy, setBusy] = useState(false), [manage, setManage] = useState<string | null>(null)
  const load = useCallback(async () => {
    const r = await saveFetch('/api/public/waitlist?token=' + encodeURIComponent(token), { inline: true }); if (r.status === 404) { setW(null); return }
    if (!r.ok) { setBad('We could not load your place just now. It will try again by itself.'); return }
    setBad(''); setW((await r.json()).waiting)
  }, [token])
  useEffect(() => { void load(); const t = setInterval(() => { if (document.visibilityState !== 'hidden') void load() }, 30_000); return () => clearInterval(t) }, [load])
  async function say(answer: 'yes' | 'no' | 'leave') {
    setBusy(true); setBad('')
    const r = await saveFetch('/api/public/waitlist', { method: 'PATCH', inline: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, answer, deposit_cents: w?.deposit?.cents ?? null }) }), d = await r.json().catch(() => ({})) as { error?: string; pay_url?: string; manage_url?: string }
    if (d.pay_url) { window.location.assign(d.pay_url); return }
    setBusy(false); if (d.manage_url) setManage(d.manage_url); await load(); if (!r.ok) setBad(d.error ?? 'That did not go through. Please try again.')
  }
  const p = { fontSize: 16, lineHeight: 1.6, margin: '0 0 14px' } as const, by = w?.until ? new Date(w.until).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: w.timezone }) : '', size = w ? `${w.party} ${w.party === 1 ? 'person' : 'people'}` : ''
  return (
    <main style={{ minHeight: '100dvh', background: BG, color: INK, fontFamily: FB, padding: '40px 16px' }}><div style={{ maxWidth: 440, margin: '0 auto' }}>
      {w === undefined ? <p style={{ ...p, textAlign: 'center', color: INK_MUTED }}>{bad || 'Loading…'}</p> : w === null ? <p style={p}>You are no longer on this list. If you still want a table, please ask the venue.</p> : <>
        <h1 style={{ ...h1Style, marginBottom: 6 }}>{w.shop}</h1>
        <p style={{ textAlign: 'center', fontSize: 15, color: INK_MUTED, margin: '0 0 20px' }}>{w.name}, {size}{w.kind === 'online' ? `, ${shortDay(w.date)}${w.time ? ` at ${clock(w.time)}` : ''}` : ''}</p>
        <div aria-live="polite" style={{ ...glassCard, padding: 20 }}>
          {w.state === 'waiting' && <><p style={{ ...p, fontSize: 20, fontWeight: 700 }}>{w.place === 1 ? 'You are first in line' : `You are number ${w.place} in line`}</p><p style={{ ...p, color: INK_MUTED }}>We cannot say how long it will be. We will text you when a table that fits {size} is free. If a small table frees, a smaller group may be asked before you.</p><button type="button" disabled={busy} onClick={() => void say('leave')} style={{ ...pillOutline, width: '100%', height: 46 }}>Leave the list</button></>}
          {w.state === 'offered' && <><p style={{ ...p, fontSize: 20, fontWeight: 700 }}>A table is free for you</p><p style={p}>{w.kind === 'door' ? `Tell us by ${by} that you are coming.` : `It is yours if you say yes by ${by}. After that it goes to the next person.`}</p>
            {w.deposit && <p style={{ ...p, fontSize: 15 }}>{w.deposit.rule}</p>}
            <button type="button" disabled={busy} onClick={() => void say('yes')} style={{ ...pillPrimary, width: '100%', height: 50, marginBottom: 10 }}>{busy ? 'One moment…' : w.deposit ? `Yes, and pay A$${(w.deposit.cents / 100).toFixed(2)}` : w.kind === 'door' ? 'We are coming' : 'Yes, book it'}</button><button type="button" disabled={busy} onClick={() => void say('no')} style={{ ...pillOutline, width: '100%', height: 46 }}>No, thank you</button></>}
          {w.state === 'accepted' && <p style={{ ...p, margin: 0 }}>{w.kind === 'door' ? 'Thank you. Please come to the front now.' : w.booked ? 'Your table is booked.' : w.pay_at ? 'You said yes. The table is yours once the deposit is paid.' : 'This booking is no longer held.'}{w.pay_at && <><br /><a href={w.pay_at} style={{ color: INK, fontWeight: 700 }}>Pay the deposit</a></>}{manage && <><br /><a href={manage} style={{ color: INK, fontWeight: 700 }}>See or change your booking</a></>}</p>}
          {OVER[w.state] && <p style={{ ...p, margin: 0 }}>{OVER[w.state]}{w.slug && w.kind === 'online' && <><br /><a href={`/book/${w.slug}`} style={{ color: INK, fontWeight: 700 }}>Look for another time</a></>}</p>}
        </div>
        {bad && <p role="alert" style={{ color: RED, fontSize: 15, marginTop: 14 }}>{bad}</p>}
      </>}
    </div></main>
  )
}
