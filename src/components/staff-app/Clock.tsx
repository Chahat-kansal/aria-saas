'use client'
/**
 * TEAM-1 — the clock card. Sent as it happens, the time saved is the server's.
 * TEAM-2 — with no signal the tap is kept on this phone with the phone's own time and sent when the connection is back;
 * the owner sees it as "clocked offline". Where the phone is, and a photo, are taken only when the owner has switched the
 * check on AND this person has agreed to the notice shown here. Both are off unless the owner turns them on.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { allTaps, deviceId, fits, forget, keepTap, newId, postTap, sendWaiting, stateAfter, tooNew, type Tap, type TapAction } from '@/lib/staff/offline-clock'
import CameraShot from '@/components/catch/CameraShot'
import type { Answers, ClockQuestion } from '@/lib/staff/clock-rules'
import { AskQuestions, StopNote } from './ClockAsk'
import { venueHm, venueYmd } from '@/lib/ui/venue-time'
import type { HomeData } from '@/lib/staff/portal-home'
import { Btn, Card, Failed, FIELD, fs, Group, hm, hoursWords, Label, Note, Own, send, Sheet, T } from './ui'
import { useWords } from './words'
import { timedFetch } from '@/lib/staff/timed-fetch'

const BREAKS = [0, 15, 30, 45, 60]
const TAP = { in: 'Clock in', break_start: 'Break', break_end: 'Back from break', out: 'Clock out' } as const satisfies Record<TapAction, string>
function BreakPicker({ value, onPick }: { value: number | null; onPick: (n: number) => void }) {
  const { w } = useWords()
  return <div style={{ display: 'flex', gap: 6 }}>{BREAKS.map(b => <button type="button" key={b} aria-pressed={value === b} onClick={() => onPick(b)} style={{ minHeight: 46, minWidth: 0, padding: 0, flex: 1, borderRadius: 12, fontSize: fs(15), fontFamily: 'inherit', cursor: 'pointer', background: value === b ? T.deep : '#fff', color: value === b ? '#fff' : T.ink, border: '1px solid ' + (value === b ? T.deep : T.rim) }}>{b === 0 ? w('None') : b + 'm'}</button>)}</div>
}

const CLOCK_URL = '/api/staff/portal/clock'
interface Checks { location: boolean; photo: boolean; agreed: boolean; notice: { title: string; lines: string[] } | null; ask_in?: ClockQuestion[]; ask_out?: ClockQuestion[] }
const NO_CHECKS: Checks = { location: false, photo: false, agreed: true, notice: null }

/** Where the phone is, asked once at the tap. Never watched. */
function whereNow(): Promise<{ lat: number; lng: number; accuracy: number } | 'refused' | 'unavailable'> {
  return new Promise(resolve => {
    if (!('geolocation' in navigator)) { resolve('unavailable'); return }
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      e => resolve(e.code === e.PERMISSION_DENIED ? 'refused' : 'unavailable'),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 },
    )
  })
}
/** Made small on the phone before it goes anywhere: about 480px, a few tens of kilobytes. */
async function smallJpeg(file: File): Promise<string | null> {
  try {
    const img = await createImageBitmap(file), k = Math.min(1, 480 / Math.max(img.width, img.height))
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.6)
  } catch { return null }
}

export function Clock({ d, onDone }: { d: HomeData; onDone: () => Promise<void> | void }) {
  const { timezone: tz } = d, { w, day: dayIn, known, lang, clock: at } = useWords()
  const [taps, setTaps] = useState<Tap[]>([]), [checks, setChecks] = useState<Checks>(NO_CHECKS), [ask, setAsk] = useState<null | (() => void)>(null)
  const cam = useRef<HTMLInputElement>(null), afterPhoto = useRef<((photo: string | null) => void) | null>(null)
  // The answer to "may this tap take a location or a photo" is read from here, not from the render the tap started in: the tap that follows
  // "I agree" was sending no location, because it still held the answer from before the agreement.
  const checksNow = useRef(checks); checksNow.current = checks
  const agreeing = useRef<Promise<unknown> | null>(null)
  const waiting = taps.filter(t => !t.done), refused = taps.filter(t => t.done && !t.ok)
  // What the screen shows is the server's answer plus the taps still on this phone.
  const firstIn = waiting.find(t => t.action === 'in'), lastBreak = [...waiting].reverse().find(t => t.action === 'break_start')
  const shown = stateAfter(d.clock.state, waiting)
  const clock = { ...d.clock, state: shown, since: d.clock.state === 'out' && firstIn ? firstIn.device_at : d.clock.since, break_since: shown === 'on_break' && lastBreak ? lastBreak.device_at : d.clock.break_since }
  // Only this person's taps: a phone someone else signed in on before may still hold theirs, and those wait for them.
  const meId = d.me.id ?? ''
  const refresh = useCallback(async () => {
    const all = (await allTaps()).filter(t => t.url === CLOCK_URL && t.who === meId)
    // Sent and accepted: nothing more to say about it.
    for (const t of all) if (t.done && t.ok) await forget(t.id)
    setTaps(all.filter(t => !(t.done && t.ok)))
  }, [meId])
  const flush = useCallback(async () => { const n = await sendWaiting(t => t.url === CLOCK_URL && t.who === meId); await refresh(); if (n) await onDone() }, [refresh, onDone, meId])
  useEffect(() => {
    void refresh().then(() => flush())
    const back = () => { if (document.visibilityState === 'visible') void flush() }
    const sent = (e: MessageEvent) => { if ((e.data as { type?: string } | null)?.type === 'staff-clock-sent') void refresh().then(() => onDone()) }
    window.addEventListener('online', flush); document.addEventListener('visibilitychange', back); navigator.serviceWorker?.addEventListener('message', sent)
    return () => { window.removeEventListener('online', flush); document.removeEventListener('visibilitychange', back); navigator.serviceWorker?.removeEventListener('message', sent) }
    // Set up again if whose taps these are becomes known later (the first paint can be a kept copy of the home page).
  }, [refresh, flush, onDone])
  useEffect(() => {
    // Backing out of the camera still clocks; the timesheet says there was no photo.
    const el = cam.current, skip = () => { const next = afterPhoto.current; afterPhoto.current = null; next?.(null) }
    el?.addEventListener('cancel', skip)
    return () => el?.removeEventListener('cancel', skip)
  }, [])
  // TEAM-8 — a read that failed is said. With no signal the answer kept from last time is right, and Home already says there is none.
  const [missed, setMissed] = useState(false)
  const readChecks = useCallback(async () => {
    let was: string | null = null
    try { was = localStorage.getItem('aria-staff-checks'); if (was) setChecks(JSON.parse(was) as Checks) } catch { /* none kept */ }
    const r = await timedFetch(CLOCK_URL), j = r.ok ? await r.json().catch(() => null) as Checks | null : null
    if (j) { setChecks(j); try { localStorage.setItem('aria-staff-checks', JSON.stringify(j)) } catch { /* private mode */ } }
    setMissed(!j && !(was && r.status === 408))
  }, [])
  useEffect(() => { void readChecks() }, [readChecks])
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [said, setSaid] = useState(''), [out, setOut] = useState(false), [brk, setBrk] = useState<number | null>(null), [fin, setFin] = useState('')
  const [now, setNow] = useState(() => Date.parse(d.now))
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])
  const [asking, setAsking] = useState<null | { action: 'in' | 'out'; go: (answers: Answers) => void }>(null), [stop, setStop] = useState<null | { says: string; go: string; again: (why: string) => void }>(null)
  const post = async (action: string, more: Record<string, unknown>, photo: string | null) => {
    setStop(null)
    setBusy(action); setErr(''); setSaid('')
    // An agreement given a moment ago is saved before this tap is sent, so the server counts it.
    if (agreeing.current) { await agreeing.current; agreeing.current = null }
    const checks = checksNow.current
    const on = checks.agreed && (checks.location || checks.photo)
    const where = on && checks.location ? await whereNow() : undefined
    const id = newId(), body = { action, ...more, client_id: id, device: deviceId(), as: meId, ...(where ? { where } : {}), ...(photo ? { photo } : {}) }
    const queue = async () => {
      if (action === 'missed_out') { setErr(w('No connection. Adding a missed finish time needs a signal.')); return }
      if (!fits(shown, action as TapAction)) { setErr(w('That is already saved on this phone and waiting to be sent.')); return }
      const at = new Date().toISOString()
      const kept = await keepTap({ id, url: CLOCK_URL, action: action as TapAction, device_at: at, who: meId, body: { ...body, device_at: at } })
      if (!kept) { setErr(w('No connection, and this phone could not keep it. Try again when you have signal.')); return }
      setOut(false); setBrk(null); await refresh()
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { await queue(); setBusy(''); return }
    const r = await postTap(CLOCK_URL, body)
    if (!r) { await queue(); setBusy(''); return }
    const j = await r.json().catch(() => ({})) as { error?: string; clock_out?: string; stop?: { go: string } }
    if (j.stop) { setOut(false); setStop({ says: String(j.error), go: j.stop.go, again: why => void post(action, { ...more, anyway: why }, photo) }); setBusy(''); return }
    if (r.ok) { setOut(false); setBrk(null); if (action === 'out') setSaid(w('Clocked out at {time}. Your manager approves the hours.', { time: at(venueHm(String(j.clock_out), tz)) })); await onDone() }
    else setErr(r.status === 401 ? 'You have been signed out. Sign in and try again.' : r.status < 500 && j.error ? j.error : 'That did not save. Please try again.')
    setBusy('')
  }
  const act = async (action: string, more: Record<string, unknown> = {}) => {
    // The venue's own questions come first, so the tap that follows can still open the camera.
    const ask = action === 'in' ? checksNow.current.ask_in : action === 'out' ? checksNow.current.ask_out : null
    if (ask?.length && !more.answers) { setOut(false); setAsking({ action: action as 'in' | 'out', go: answers => { setAsking(null); void act(action, { ...more, answers }) } }); return }
    const go = () => {
      const checks = checksNow.current
      // The camera has to open from the tap itself, so it goes first; the rest follows once a photo is taken or skipped.
      if (checks.photo && checks.agreed && (action === 'in' || action === 'out') && cam.current) { afterPhoto.current = photo => void post(action, more, photo); cam.current.value = ''; cam.current.click(); return }
      void post(action, more, null)
    }
    // Asked once, before the first tap that would take anything. Saying no still clocks.
    let later = false
    try { later = !!sessionStorage.getItem('aria-staff-checks-later') } catch { /* private mode */ }
    if ((checks.location || checks.photo) && !checks.agreed && checks.notice && !later) { setAsk(() => go); return }
    go()
  }
  const agree = (yes: boolean) => {
    const then = ask; setAsk(null)
    if (yes) {
      const next = { ...checksNow.current, agreed: true }
      const keep = (c: Checks) => { checksNow.current = c; setChecks(c); try { localStorage.setItem('aria-staff-checks', JSON.stringify(c)) } catch { /* private mode */ } }
      keep(next)
      // Not waited for here: the camera can only open inside this tap. The tap itself waits for it (see post).
      agreeing.current = send(CLOCK_URL, 'PUT', { agree: true }).then(r => { if (!r.ok) { keep({ ...next, agreed: false }); setErr(r.error) } })
    } else try { sessionStorage.setItem('aria-staff-checks-later', '1') } catch { /* private mode */ }
    then?.()
  }
  const kept = (
    <>
      <CameraShot ref={cam} onShot={async f => { const next = afterPhoto.current; afterPhoto.current = null; next?.(f ? await smallJpeg(f) : null) }} />
      {waiting.length > 0 && <div data-testid="clock-waiting" data-count={waiting.length}><Note tone="warn">{w('Saved on this phone with no signal: {list}.', { list: waiting.map(t => `${w(TAP[t.action])} ${at(venueHm(t.device_at, tz))}`).join(', ') })} {w('It is sent when you are back in range, and your manager will see it was clocked offline.')}</Note></div>}
      {waiting.some(tooNew) && <Note tone="warn">{w('This was kept by a newer version of the app. Close the app and open it again, and it will be sent. It is still on this phone.')}</Note>}
      {refused.map(t => <Note key={t.id}>{w('{what} at {time} could not be recorded.', { what: w(TAP[t.action]), time: at(venueHm(t.device_at, tz)) })} {known(t.said ?? '')} {w('Tell your manager the time.')} <button type="button" onClick={() => void forget(t.id).then(refresh)} style={{ minHeight: 44, padding: '0 12px', marginLeft: 4, borderRadius: 10, border: '1px solid currentColor', background: 'none', color: 'inherit', font: 'inherit', fontWeight: 600, cursor: 'pointer' }}>OK</button></Note>)}
      {stop && <StopNote key={stop.says} says={stop.says} go={stop.go} busy={!!busy} onGo={stop.again} onWait={() => setStop(null)} />}
      {asking && <Sheet title={w(asking.action === 'in' ? 'Before you start' : 'Before you go')} onClose={() => setAsking(null)}><AskQuestions list={(asking.action === 'in' ? checks.ask_in : checks.ask_out) ?? []} label={w(TAP[asking.action])} onDone={asking.go} /></Sheet>}
      {ask && checks.notice && (
        <Sheet title={w('Before you clock')} onClose={() => setAsk(null)}>
          {/* What a person agrees to is kept word for word in English, as the early-pay agreement is. The page says so in their language. */}
          {lang !== 'en' && <Note tone="warn">{w('It is written in English. If any of it is not clear, ask your manager before you agree.')}</Note>}
          <p style={{ fontSize: fs(15.5), fontWeight: 600, color: T.ink, lineHeight: 1.45, margin: '10px 0 8px' }}><Own>{checks.notice.title}.</Own></p>
          {checks.notice.lines.map(l => <p key={l} style={{ fontSize: fs(15), color: T.ink, lineHeight: 1.5, margin: '0 0 10px' }}><Own>{l}</Own></p>)}
          <Btn style={{ width: '100%', marginTop: 6 }} onClick={() => agree(true)}>{w('I agree')}</Btn>
          <Btn kind="plain" style={{ width: '100%', marginTop: 10 }} onClick={() => agree(false)}>{w('Not now, clock without it')}</Btn>
        </Sheet>
      )}
      {missed && <div style={{ marginTop: 12 }}><Failed what={w('What your work asks at the clock')} onTry={() => void readChecks()}>{w('You can still clock in and out.')}</Failed></div>}
    </>
  )
  const close = useCallback(() => setOut(false), [])
  const mins = clock.since ? Math.max(0, Math.floor((now - Date.parse(clock.since)) / 60_000)) : 0
  const next = d.shifts.find(s => s.start_time.slice(0, 10) === d.today && !s.declined_at)
  const askBreak = clock.break_minutes === 0 && mins > 300
  if (clock.state === 'missed_out') {
    const day = venueYmd(clock.since, tz)
    return (
      <div data-testid="clock-state" data-state="missed_out"><Card accent={T.amber}>
        <h2 style={{ fontFamily: T.display, fontSize: fs(24), fontWeight: 600, margin: 0, color: T.ink }}>{w('You didn’t clock out on {day}', { day: dayIn(day, { weekday: 'long' }) })}</h2>
        <p style={{ fontSize: fs(15), color: T.muted, margin: '4px 0 0' }}>{w('You started at {time}. When did you finish?', { time: at(venueHm(clock.since, tz)) })}</p>
        <Label text={w('Finish time')}><input type="time" value={fin} onChange={e => setFin(e.target.value)} style={FIELD} /></Label>
        <Group text={w('Break taken')}><BreakPicker value={brk} onPick={setBrk} /></Group>
        {/* Earlier than the start means it ran past midnight. */}
        <Btn style={{ width: '100%', marginTop: 16 }} disabled={!fin || brk === null} busy={busy === 'missed_out'} onClick={() => { const past = fin <= venueHm(clock.since, tz); const on = past ? new Date(Date.parse(day + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10) : day; void act('missed_out', { finished_at: `${on}T${fin}`, break_minutes: brk }) }}>{w('Save my finish time')}</Btn>
        {err && <Note>{err}</Note>}
        {kept}
      </Card></div>
    )
  }
  return (
    <div data-testid="clock-state" data-state={clock.state}><Card style={clock.state === 'out' ? undefined : { background: T.deep, borderColor: T.deep, color: '#fff' }}>
      {clock.state === 'out' ? (
        <>
          {next && <p style={{ fontSize: fs(15), color: T.muted, margin: '0 0 12px' }}>{w('You’re on at {time} today.', { time: at(hm(next.start_time)) })}</p>}
          <Btn data-testid="clock-button" data-action="in" style={{ width: '100%', minHeight: 60, fontSize: fs(18) }} kind={next ? 'main' : 'soft'} busy={busy === 'in'} onClick={() => void act('in')}>{w('Clock in')}</Btn>
        </>
      ) : (
        <>
          <div style={{ fontSize: fs(14.5), opacity: 0.9 }}>{clock.state === 'on_break' ? w('On a break since {time}', { time: at(venueHm(clock.break_since, tz)) }) : w('Working since {time}', { time: at(venueHm(clock.since, tz)) })}</div>
          <div style={{ fontFamily: T.display, fontSize: fs(40), fontWeight: 600, lineHeight: 1.1, fontVariantNumeric: 'lining-nums' }}>{hoursWords((clock.state === 'on_break' && clock.break_since ? Math.max(0, Math.floor((now - Date.parse(clock.break_since)) / 60_000)) : mins) / 60)}</div>
          {clock.state === 'working' && clock.break_minutes > 0 && <div style={{ fontSize: fs(14), opacity: 0.85 }}>{w('{n} min break taken', { n: clock.break_minutes })}</div>}
          <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
            {clock.state === 'working'
              ? <><Btn data-testid="clock-button" data-action="break_start" style={{ flex: 1, background: '#fff', color: T.deep, border: 'none' }} busy={busy === 'break_start'} onClick={() => void act('break_start')}>{w('Start break')}</Btn><Btn data-testid="clock-button" data-action="out" style={{ flex: 1, background: 'transparent', color: '#fff', border: '1px solid rgba(255,255,255,.55)' }} busy={busy === 'out'} onClick={() => (askBreak ? setOut(true) : void act('out'))}>{w('Clock out')}</Btn></>
              : <Btn data-testid="clock-button" data-action="break_end" style={{ flex: 1, background: '#fff', color: T.deep, border: 'none' }} busy={busy === 'break_end'} onClick={() => void act('break_end')}>{w('Back to work')}</Btn>}
          </div>
        </>
      )}
      {said && <Note tone="good">{said}</Note>}
      {err && <Note>{err}</Note>}
      {kept}
      {out && (
        <Sheet title={w('Did you take a break?')} onClose={close}>
          <p style={{ fontSize: fs(15), color: T.muted, lineHeight: 1.5, margin: '0 0 12px' }}>{w('You have been on for {time} and no break is recorded.', { time: hoursWords(mins / 60) })}</p>
          <BreakPicker value={brk} onPick={setBrk} />
          <Btn style={{ width: '100%', marginTop: 16 }} disabled={brk === null} busy={busy === 'out'} onClick={() => void act('out', { break_minutes: brk })}>{w('Clock out')}</Btn>
          {err && <Note>{err}</Note>}
        </Sheet>
      )}
    </Card></div>
  )
}
