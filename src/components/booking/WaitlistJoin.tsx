'use client'
/** MS-BOOK (M199) — the time a guest wanted is taken: leave a name and mobile, and be texted if it frees. Joining is the yes to that text, and the words say so. No waiting time is ever shown. */
import { useState } from 'react'
import TurnstileWidget from '@/components/security/TurnstileWidget'
import { saveFetch } from '@/lib/api/save-fetch'
import { clock } from '@/lib/bookings/waitlist-rules'
import { FB, glassCard, INK, INK_MUTED, pillOutline, pillPrimary, RED } from './tokens'

const input: React.CSSProperties = { width: '100%', padding: '12px 14px', borderRadius: 12, border: '1px solid rgba(10,10,10,0.12)', background: '#fff', color: INK, fontSize: 16, minHeight: 48, boxSizing: 'border-box', fontFamily: FB, marginTop: 4 }
export function WaitlistJoin({ businessId, shop, date, dateWords, party, serviceId, taken, noneFree }: { businessId: string; shop: string; date: string; dateWords: string; party: number; serviceId: string | null; taken: string[]; noneFree: boolean }) {
  const [open, setOpen] = useState(false), [time, setTime] = useState(''), [name, setName] = useState(''), [phone, setPhone] = useState(''), [human, setHuman] = useState(''), [busy, setBusy] = useState(false), [bad, setBad] = useState(''), [done, setDone] = useState<{ token: string; place: number } | null>(null)
  if (!taken.length) return null
  async function join() {
    setBusy(true); setBad('')
    const r = await saveFetch('/api/public/waitlist', { method: 'POST', inline: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, name, phone, party, date, time, service_id: serviceId, turnstile_token: human }) }), d = await r.json().catch(() => ({})) as { token?: string; place?: number; error?: string }
    setBusy(false); if (r.ok && d.token) setDone({ token: d.token, place: d.place ?? 1 }); else setBad(d.error ?? 'That did not go through. Please try again.')
  }
  if (done) return (
    <div role="status" style={{ ...glassCard, padding: 18, marginBottom: 20, fontFamily: FB, color: INK }}>
      <p style={{ fontSize: 16, fontWeight: 700, margin: '0 0 6px' }}>You are on the waitlist</p>
      <p style={{ fontSize: 14, lineHeight: 1.55, margin: 0 }}>{done.place === 1 ? 'You are first in line' : `There ${done.place === 2 ? 'is 1 group' : `are ${done.place - 1} groups`} before you`} for {clock(time)} on {dateWords}. We will text you if a table frees. This is not a booking.</p>
      <a href={`/book/waitlist/${done.token}`} style={{ color: INK, fontWeight: 700, fontSize: 14, display: 'inline-block', padding: '12px 0 0' }}>See your place, or leave the list</a>
    </div>
  )
  if (!open) return <div style={{ textAlign: 'center', marginBottom: 20 }}><p style={{ fontFamily: FB, fontSize: 14, color: INK_MUTED, margin: '0 0 10px' }}>{noneFree ? 'Every time is taken.' : 'Is the time you want taken?'}</p><button type="button" onClick={() => setOpen(true)} style={{ ...pillOutline, width: '100%', height: 46 }}>Join the waitlist</button></div>
  const ready = !!time && !!name.trim() && phone.replace(/\D/g, '').length >= 9
  return (
    <div style={{ ...glassCard, padding: 18, marginBottom: 20, fontFamily: FB, color: INK, fontSize: 14 }}>
      <p style={{ fontSize: 16, fontWeight: 700, margin: '0 0 12px' }}>Join the waitlist</p>
      <label style={{ display: 'block', marginBottom: 12 }}>Which time?<select value={time} onChange={e => setTime(e.target.value)} style={input}><option value="">Choose a taken time</option>{taken.map(t => <option key={t} value={t}>{clock(t)}</option>)}</select></label>
      <label style={{ display: 'block', marginBottom: 12 }}>Your name<input autoComplete="name" value={name} onChange={e => setName(e.target.value)} style={input} /></label>
      <label style={{ display: 'block', marginBottom: 12 }}>Your mobile<input type="tel" autoComplete="tel" placeholder="0412 345 678" value={phone} onChange={e => setPhone(e.target.value)} style={input} /></label>
      <p style={{ color: INK_MUTED, lineHeight: 1.5, margin: '0 0 12px' }}>By joining you agree that {shop} may text you about this table. Nothing else is sent, and your details are deleted after the day.</p>
      {bad && <p role="alert" style={{ color: RED, margin: '0 0 12px' }}>{bad}</p>}
      <TurnstileWidget onToken={setHuman} theme="light" />
      <button type="button" disabled={busy || !ready} onClick={() => void join()} style={{ ...pillPrimary, width: '100%', height: 48, opacity: busy || !ready ? 0.55 : 1 }}>{busy ? 'Joining…' : `Join for ${party} ${party === 1 ? 'person' : 'people'}`}</button>
    </div>
  )
}
