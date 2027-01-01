'use client'
import { useEffect, useRef, useState } from 'react'
import AriaStand from '@/components/aria-live/AriaStand'
import { saveFetch } from '@/lib/api/save-fetch'
import { digits, type ShiftDesk } from './use-shift'

export interface People { owner: string; staff: Array<{ id: string; name: string }> }
export interface Entry { scope: 'owner' | 'staff'; name: string }
const letters = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('')
const HOLD = 900

/** The first screen: the time, who is here, and one thing to do. Closed, it opens the shop; locked, it asks for a PIN. */
export default function Lock({ mode, d, people, now, onIn }: { mode: 'welcome' | 'locked'; d: ShiftDesk; people: People | null; now: Date; onIn: (e: Entry | null) => void }) {
  const [who, setWho] = useState<string | null>(null), [pin, setPin] = useState(''), [bad, setBad] = useState(''), [checking, setChecking] = useState(false), [clockIn, setClockIn] = useState<{ pin: string; name: string } | null>(null)
  const [float, setFloat] = useState(''), [holding, setHolding] = useState(false), timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const list = [{ id: 'owner', name: people?.owner ?? 'Owner' }, ...(people?.staff ?? [])]
  const start = () => { if (timer.current || d.busy) return; setHolding(true); timer.current = setTimeout(() => { timer.current = null; setHolding(false); void d.open(float).then(ok => { if (ok) onIn(null) }) }, HOLD) }
  const stop = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; setHolding(false) }
  useEffect(() => stop, [])
  async function check(next: string) {
    setChecking(true)
    const r = await saveFetch('/api/pos/canopy-pin', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: d.v?.business.id, pin: next }) })
    const j = await r.json().catch(() => null) as { valid?: boolean; scope?: 'owner' | 'staff'; name?: string; source?: string; already_clocked_in?: boolean } | null
    setChecking(false); setPin('')
    if (!r.ok) { setBad(r.status === 429 ? 'Too many tries. Wait a minute.' : 'That couldn’t be checked. Try again.'); return }
    if (!j?.valid || !j.scope) { setBad('That PIN isn’t right.'); return }
    if (j.scope === 'staff' && j.source === 'pos_staff' && !j.already_clocked_in) { setClockIn({ pin: next, name: j.name ?? '' }); return }
    onIn({ scope: j.scope, name: j.name ?? '' })
  }
  const press = (k: string) => { if (checking) return; setBad(''); const next = k === 'back' ? pin.slice(0, -1) : (pin + k).slice(0, 4); setPin(next); if (next.length === 4) void check(next) }
  const keys = useRef(press); keys.current = press
  useEffect(() => { if (!who) return; const f = (e: KeyboardEvent) => { if (/^\d$/.test(e.key)) keys.current(e.key); else if (e.key === 'Backspace') keys.current('back'); else if (e.key === 'Escape') setWho(null) }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) }, [who])
  async function doClockIn(yes: boolean) {
    const c = clockIn!; setChecking(true)
    if (yes) { const r = await saveFetch('/api/staff/timesheets/clock-in', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: c.pin }) }); if (!r.ok) { const j = await r.json().catch(() => null) as { error?: string } | null; setChecking(false); setBad(j?.error ?? 'You weren’t clocked in. Try again.'); return } }
    onIn({ scope: 'staff', name: c.name })
  }
  const ready = !!d.v?.ready, phase = d.v?.phase
  return <section data-mirror-private="" className="os-lock" aria-label={mode === 'locked' ? 'Locked' : 'Welcome'}>
    {!who && !clockIn && <AriaStand height={170} line={mode === 'locked' ? 'Who’s there?' : 'Good to see you.'} />}
    <p className="os-lock-date">{now.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    <p className="os-lock-time">{now.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?[ap]m/i, '')}</p>
    {clockIn ? <div className="os-lock-act"><p>Hi {clockIn.name}. Start your shift?</p>{bad && <p className="os-lock-bad" role="alert">{bad}</p>}<div className="cn-row"><button className="os-btn os-hot" disabled={checking} onClick={() => void doClockIn(true)}>Clock in</button><button className="os-btn" disabled={checking} onClick={() => void doClockIn(false)}>Not now</button></div></div>
      : mode === 'locked' && who ? <div className="os-lock-act"><p>{list.find(p => p.id === who)?.name}, your PIN</p>
        <div className="os-dots" aria-label={`${pin.length} of 4`}>{[0, 1, 2, 3].map(i => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
        <p className="os-lock-bad" role="alert">{bad}</p>
        <div className="os-pad">{['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'].map((k, i) => k ? <button key={k} onClick={() => press(k)} aria-label={k === 'back' ? 'Delete' : k}>{k === 'back' ? '⌫' : k}</button> : <span key={i} />)}</div>
        <button className="os-link" onClick={() => { setWho(null); setPin(''); setBad('') }}>Someone else</button></div>
      : mode === 'locked' ? <div className="os-people">{list.map((p, i) => <button key={p.id} onClick={() => setWho(p.id)} className={i === 0 ? 'me' : ''}><span aria-hidden="true">{letters(p.name)}</span>{p.name.split(' ')[0]}</button>)}</div>
      : <div className="os-lock-act">
        <div className="os-people"><button className="me" tabIndex={-1} aria-hidden="true"><span>{letters(people?.owner ?? '')}</span>{people?.owner}</button></div>
        {d.err && <p className="os-lock-bad" role="alert">{d.err}</p>}
        {phase && !ready && <p className="os-lock-note">Opening from Canopy isn’t switched on yet.</p>}
        {ready && d.needsFloat && <label className="os-float">Cash in the drawer<input inputMode="decimal" placeholder={(d.v?.last_float ?? 0).toFixed(2)} value={float} onChange={e => setFloat(digits(e.target.value))} /></label>}
        {ready && <button className={'os-hold' + (holding ? ' on' : '')} disabled={d.busy} onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); start() }} onPointerUp={stop} onPointerCancel={stop} onContextMenu={e => e.preventDefault()}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); start() } }} onKeyUp={stop} onBlur={stop}><i className="os-orb" aria-hidden="true" /><b>{d.busy ? 'Opening…' : phase === 'closed' ? 'Hold to open again' : 'Hold to open the shop'}</b></button>}
        <button className="os-link" onClick={() => onIn(null)}>Just look around</button></div>}
  </section>
}
