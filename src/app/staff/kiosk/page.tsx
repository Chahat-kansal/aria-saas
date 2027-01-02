'use client'
/**
 * TEAM-2 — the wall tablet clock. Big names, a PIN, one big button. It runs on the tablet's own key, not on a login.
 *
 * WITH NO CONNECTION it still works: the names come from the last list it loaded, each tap is kept on the tablet with the
 * tablet's own time and sent when the connection is back. A PIN cannot be checked offline, so none is asked, and the
 * owner is told on that timesheet. The same tap is never recorded twice.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { sayClock, timesIn } from '@/lib/staff/clock-words'
import { venueHm } from '@/lib/ui/venue-time'
import { allTaps, forget, keepTap, newId, postTap, sendWaiting, stateAfter, tooNew, type Tap, type TapAction } from '@/lib/staff/offline-clock'
import { NEWER_SAID } from '@/lib/offline-version'
import { AskQuestions, StopNote } from '@/components/staff-app/ClockAsk'
import type { Answers, ClockQuestion } from '@/lib/staff/clock-rules'
import { mayRestart } from '@/lib/staff/install'
import { Btn, Note, T } from '@/components/staff-app/ui'

interface Person { id: string; name: string; color: string; has_pin: boolean; state: 'out' | 'working' | 'on_break'; since: string | null; break_minutes: number; today: string | null }
interface List { tablet: string; venue: string; timezone: string; people: Person[]; now: string; ask_in?: ClockQuestion[]; ask_out?: ClockQuestion[] }
const URL = '/api/staff/portal/kiosk', KEY = 'aria-kiosk-key'
const DONE: Record<TapAction, string> = { in: 'Clocked in', break_start: 'On a break', break_end: 'Back at work', out: 'Clocked out' }
const BREAKS = [0, 15, 30, 45, 60]
const big: React.CSSProperties = { minHeight: 84, fontSize: 24, borderRadius: 18, width: '100%' }

export default function KioskPage() {
  const [key, setKey] = useState<string | null>(null), [ready, setReady] = useState(false), [list, setList] = useState<List | null>(null), [off, setOff] = useState(false), [gone, setGone] = useState(false)
  const [who, setWho] = useState<Person | null>(null), [pin, setPin] = useState(''), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [said, setSaid] = useState(''), [taps, setTaps] = useState<Tap[]>([]), [brk, setBrk] = useState<number | null>(null), [clock, setClock] = useState('')
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null), opened = useRef(Date.now()), [full, setFull] = useState(true)
  const [asking, setAsking] = useState<null | { action: 'in' | 'out'; brk?: number }>(null), [stop, setStop] = useState<null | { says: string; go: string; again: (why: string) => void }>(null)

  const load = useCallback(async (k: string) => {
    try {
      const r = await fetch(URL, { headers: { 'x-kiosk-key': k } })
      if (r.status === 401) { setGone(true); return }
      if (!r.ok) throw new Error()
      setList(await r.json() as List); setOff(r.headers.get('x-aria-kept') === '1'); setGone(false)
    } catch { setOff(true) }
  }, [])
  const refresh = useCallback(async () => { const all = (await allTaps()).filter(t => t.url === URL); for (const t of all) if (t.done && t.ok) await forget(t.id); setTaps(all.filter(t => !(t.done && t.ok))) }, [])
  const flush = useCallback(async (k: string) => { const n = await sendWaiting(t => t.url === URL); await refresh(); if (n) await load(k) }, [refresh, load])

  useEffect(() => {
    // The owner's set-up page hands the key over in the address, once; after that it lives on this tablet only.
    let k: string | null = null
    try {
      const fromLink = new URLSearchParams(window.location.hash.slice(1)).get('k')
      if (fromLink) { localStorage.setItem(KEY, fromLink); history.replaceState(null, '', window.location.pathname) }
      k = localStorage.getItem(KEY)
    } catch { /* storage off */ }
    setKey(k); setReady(true)
    if (!k) return
    void load(k); void refresh().then(() => flush(k!))
    const tick = setInterval(() => { void load(k!); void flush(k!) }, 30_000)
    const back = () => void flush(k!).then(() => load(k!))
    window.addEventListener('online', back)
    return () => { clearInterval(tick); window.removeEventListener('online', back) }
  }, [load, refresh, flush])
  useEffect(() => {
    const show = () => setClock(new Date().toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: list?.timezone }))
    show(); const t = setInterval(show, 10_000); return () => clearInterval(t)
  }, [list?.timezone])

  // The screen stays on while the clock is showing. A browser that cannot do this leaves it to the tablet's own settings.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null, over = false
    const hold = async () => { if (document.visibilityState !== 'visible') return; try { const l = await (navigator as Navigator & { wakeLock?: { request: (k: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null; if (over) void l?.release(); else lock = l } catch { /* low battery, or not allowed */ } }
    const seen = () => setFull(!!document.fullscreenElement || window.matchMedia?.('(display-mode: fullscreen), (display-mode: standalone)').matches || !document.documentElement.requestFullscreen)
    void hold(); seen()
    document.addEventListener('visibilitychange', hold); document.addEventListener('fullscreenchange', seen)
    return () => { over = true; void lock?.release().catch(() => undefined); document.removeEventListener('visibilitychange', hold); document.removeEventListener('fullscreenchange', seen) }
  }, [])
  useEffect(() => {
    const t = setInterval(() => {
      const hour = Number(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', timeZone: list?.timezone }).slice(0, 2))
      if (list && mayRestart({ open_ms: Date.now() - opened.current, venue_hour: hour, someone_open: !!who, waiting: taps.filter(x => !x.done).length, online: !off && navigator.onLine !== false })) window.location.reload()
    }, 60_000)
    return () => clearInterval(t)
  }, [list, who, taps, off])
  // "Clocked in, Sam" is for Sam, not for whoever walks up next.
  useEffect(() => { if (!said) return; const t = setTimeout(() => setSaid(''), 12_000); return () => clearTimeout(t) }, [said])

  const close = useCallback(() => { setWho(null); setPin(''); setOpen(false); setErr(''); setBrk(null); setAsking(null); setStop(null) }, [])
  // Nobody's name is left open on a wall for the next person.
  const touch = useCallback(() => { if (idle.current) clearTimeout(idle.current); idle.current = setTimeout(close, 40_000) }, [close])
  useEffect(() => { if (who) touch(); return () => { if (idle.current) clearTimeout(idle.current) } }, [who, pin, open, touch])

  if (!ready) return null
  if (!key || gone) return (
    <div style={{ maxWidth: 520, margin: '12vh auto 0', textAlign: 'center' }}>
      <h1 style={{ fontFamily: T.display, fontSize: 30, color: T.ink, margin: 0 }}>{gone ? 'This tablet has been switched off as the clock' : 'This tablet is not the clock yet'}</h1>
      <p style={{ fontSize: 17, color: T.muted, lineHeight: 1.5 }}>The owner sets it up once: sign in on this tablet, open Staff app set-up, and choose “Make this tablet the clock”.</p>
      <a href="/staff/setup" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 52, padding: '0 22px', borderRadius: 14, background: T.deep, color: '#fff', fontSize: 17, fontWeight: 600, textDecoration: 'none' }}>Open set-up</a>
    </div>
  )
  if (!list) return <div style={{ textAlign: 'center', marginTop: '20vh', fontSize: 18, color: T.muted }}>{off ? 'No connection, and this tablet has not loaded the team yet. Connect it once to start.' : 'Loading…'}</div>

  const tz = list.timezone
  const mine = (id: string) => taps.filter(t => !t.done && t.who === id)
  const stateOf = (p: Person) => stateAfter(p.state, mine(p.id)) as Person['state']
  const pick = (p: Person) => { setWho(p); setPin(''); setErr(''); setSaid(''); setBrk(null); setOpen(off) }

  const tap = async (action: TapAction, breakMinutes?: number, more: { answers?: Answers; anyway?: string } = {}) => {
    if (!who) return
    const ask = action === 'in' ? list.ask_in : action === 'out' ? list.ask_out : null
    if (ask?.length && !more.answers) { setAsking({ action: action as 'in' | 'out', brk: breakMinutes }); return }
    setAsking(null); setStop(null)
    setBusy(true); setErr('')
    const id = newId(), at = new Date().toISOString()
    // A tap kept on the tablet never carries the PIN: nothing a person typed is stored on a shared device.
    const body = (deviceAt?: string) => ({ action: 'punch', staff_id: who.id, pin: deviceAt ? '' : pin, tap: { action, client_id: id, ...more, ...(breakMinutes != null ? { break_minutes: breakMinutes } : {}), ...(deviceAt ? { device_at: deviceAt } : {}) } })
    const keep = async () => {
      const ok = await keepTap({ id, url: URL, headers: { 'x-kiosk-key': key }, action, device_at: at, who: who.id, body: body(at) })
      if (!ok) { setErr('No connection, and this tablet could not keep it. Tell your manager your time.'); return }
      await refresh(); setSaid(`${DONE[action]}, ${who.name}. ${sayClock('en', venueHm(at, tz))}. Kept on this tablet until the connection is back.`); close()
    }
    let r: Response | null = null
    if (!off && navigator.onLine !== false) r = await postTap(URL, body(), { 'x-kiosk-key': key })
    if (!r) { setOff(true); await keep(); setBusy(false); return }
    const j = await r.json().catch(() => ({})) as { error?: string; stop?: { go: string } }
    if (j.stop) setStop({ says: String(j.error), go: j.stop.go, again: why => void tap(action, breakMinutes, { ...more, anyway: why }) })
    else if (r.ok) { setSaid(`${DONE[action]}, ${who.name}. ${sayClock('en', venueHm(at, tz))}.`); close(); await load(key) }
    else { setErr(r.status < 500 && j.error ? j.error : 'That did not save. Try again.'); if (r.status === 401 || r.status === 429) { setPin(''); setOpen(false) } }
    setBusy(false)
  }
  const st = who ? stateOf(who) : 'out'
  const longNoBreak = !!who && st === 'working' && who.break_minutes === 0 && !!who.since && Date.now() - Date.parse(who.since) > 5 * 3600_000 && mine(who.id).length === 0
  const refused = taps.filter(t => t.done && !t.ok), waiting = taps.filter(t => !t.done)

  return (
    <div onPointerDown={() => who && touch()}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 14 }}>
        <h1 style={{ fontFamily: T.display, fontSize: 30, fontWeight: 600, color: T.ink, margin: 0 }}>{list.venue || 'Clock'}</h1>
        <span style={{ fontFamily: T.display, fontSize: 30, color: T.ink, fontVariantNumeric: 'lining-nums' }}>{clock}</span>
      </header>
      {off && <Note tone="warn">No connection. You can still clock: it is kept on this tablet and sent when the connection is back. PINs cannot be checked offline, so your manager will see that.</Note>}
      {waiting.length > 0 && <Note tone="warn">{waiting.length} {waiting.length === 1 ? 'tap is' : 'taps are'} waiting on this tablet to be sent.</Note>}
      {waiting.some(tooNew) && <Note tone="warn">{NEWER_SAID}</Note>}
      {refused.map(t => <Note key={t.id}>A tap from {sayClock('en', venueHm(t.device_at, tz))} could not be recorded: {t.said} <button type="button" onClick={() => void forget(t.id).then(refresh)} style={{ minHeight: 44, padding: '0 14px', marginLeft: 6, borderRadius: 10, border: '1px solid currentColor', background: 'none', color: 'inherit', font: 'inherit', fontWeight: 600, cursor: 'pointer' }}>OK</button></Note>)}
      {said && <Note tone="good">{said}</Note>}

      {!who && (
        <>
          <p style={{ fontSize: 17, color: T.muted, margin: '16px 2px 12px' }}>Tap your name.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
            {list.people.map(p => { const s = stateOf(p); return (
              <button type="button" key={p.id} onClick={() => pick(p)} style={{ minHeight: 104, borderRadius: 18, border: '1px solid ' + (s === 'out' ? T.line : T.deep), background: s === 'out' ? '#fff' : T.deep, color: s === 'out' ? T.ink : '#fff', fontFamily: 'inherit', cursor: 'pointer', padding: '10px 12px', textAlign: 'left', boxShadow: T.shadow }}>
                <span style={{ display: 'block', fontSize: 21, fontWeight: 700, overflowWrap: 'anywhere' }}>{p.name}</span>
                <span style={{ display: 'block', fontSize: 15, opacity: 0.85, marginTop: 4 }}>{s === 'working' ? 'Working' : s === 'on_break' ? 'On a break' : p.today ? `On today ${timesIn('en', p.today)}` : 'Not on the clock'}</span>
              </button>
            ) })}
          </div>
          {!full && <Btn kind="plain" style={{ width: '100%', marginTop: 18 }} onClick={() => void document.documentElement.requestFullscreen().catch(() => undefined)}>Fill the screen</Btn>}
          {!list.people.length && <p style={{ fontSize: 17, color: T.muted }}>Nobody is on the team list yet.</p>}
        </>
      )}

      {who && !open && (
        <div style={{ maxWidth: 380, margin: '14px auto 0', textAlign: 'center' }}>
          <h2 style={{ fontFamily: T.display, fontSize: 28, color: T.ink, margin: 0 }}>{who.name}</h2>
          {!who.has_pin ? <Note tone="warn">You have no tablet PIN yet. Set one in the My shifts app under More, or ask your manager to set one.</Note> : (
            <>
              <p style={{ fontSize: 17, color: T.muted, margin: '6px 0 12px' }}>Type your PIN</p>
              <div aria-label={`${pin.length} digits typed`} style={{ fontSize: 34, letterSpacing: 10, minHeight: 46, color: T.ink }}>{'•'.repeat(pin.length)}</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginTop: 8 }}>
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'OK'].map(k => (
                  <button type="button" key={k} disabled={busy || (k === 'OK' && pin.length < 4)} onClick={() => { if (k === 'Clear') setPin(''); else if (k === 'OK') setOpen(true); else if (pin.length < 6) setPin(pin + k) }}
                    style={{ minHeight: 72, borderRadius: 16, fontSize: k.length > 1 ? 18 : 28, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', border: '1px solid ' + (k === 'OK' ? T.deep : '#cfd9d3'), background: k === 'OK' ? T.deep : '#fff', color: k === 'OK' ? '#fff' : T.ink, opacity: k === 'OK' && pin.length < 4 ? 0.5 : 1 }}>{k}</button>
                ))}
              </div>
            </>
          )}
          {err && <Note>{err}</Note>}
          <Btn kind="plain" style={{ width: '100%', marginTop: 14, minHeight: 60, fontSize: 18 }} onClick={close}>Not me, go back</Btn>
        </div>
      )}

      {who && open && (
        <div style={{ maxWidth: 440, margin: '14px auto 0', textAlign: 'center' }}>
          <h2 style={{ fontFamily: T.display, fontSize: 28, color: T.ink, margin: 0 }}>{who.name}</h2>
          <p style={{ fontSize: 17, color: T.muted, margin: '6px 0 16px' }}>{st === 'working' ? `Working${who.since && !mine(who.id).length ? ' since ' + sayClock('en', venueHm(who.since, tz)) : ''}` : st === 'on_break' ? 'On a break' : who.today ? `You're on ${who.today} today` : 'Not on the clock'}</p>
          {stop ? <div style={{ textAlign: 'left' }}><StopNote says={stop.says} go={stop.go} busy={busy} onGo={stop.again} onWait={close} big /></div>
            : asking ? <div style={{ textAlign: 'left' }}><AskQuestions list={(asking.action === 'in' ? list.ask_in : list.ask_out) ?? []} label={asking.action === 'in' ? 'Clock in' : 'Clock out'} busy={busy} onDone={a => void tap(asking.action, asking.brk, { answers: a })} big /></div>
            : <>
          {st === 'out' && <Btn style={big} busy={busy} onClick={() => void tap('in')}>Clock in</Btn>}
          {st === 'on_break' && <Btn style={big} busy={busy} onClick={() => void tap('break_end')}>Back to work</Btn>}
          {st === 'working' && (
            <>
              <Btn style={big} kind="soft" busy={busy} onClick={() => void tap('break_start')}>Start break</Btn>
              {longNoBreak && (
                <div role="group" aria-label="Break taken" style={{ margin: '16px 0 0', textAlign: 'left' }}>
                  <div style={{ fontSize: 16, color: T.ink, marginBottom: 8 }}>No break is recorded. How long did you take?</div>
                  <div style={{ display: 'flex', gap: 8 }}>{BREAKS.map(b => <button type="button" key={b} aria-pressed={brk === b} onClick={() => setBrk(b)} style={{ flex: 1, minHeight: 60, borderRadius: 14, fontSize: 18, fontFamily: 'inherit', cursor: 'pointer', background: brk === b ? T.deep : '#fff', color: brk === b ? '#fff' : T.ink, border: '1px solid ' + (brk === b ? T.deep : '#cfd9d3') }}>{b === 0 ? 'None' : b + 'm'}</button>)}</div>
                </div>
              )}
              <Btn style={{ ...big, marginTop: 14 }} busy={busy} disabled={longNoBreak && brk === null} onClick={() => void tap('out', longNoBreak ? brk ?? 0 : undefined)}>Clock out</Btn>
            </>
          )}
            </>}
          {err && <Note>{err}</Note>}
          <Btn kind="plain" style={{ width: '100%', marginTop: 14, minHeight: 60, fontSize: 18 }} onClick={close}>Done</Btn>
        </div>
      )}
    </div>
  )
}
