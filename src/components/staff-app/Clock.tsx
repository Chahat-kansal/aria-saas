'use client'
/** TEAM-1 — the clock card. The time saved is the server's. Nothing about where the phone is, and no photo, is taken. */
import { useCallback, useEffect, useState } from 'react'
import { venueDay, venueHm, venueYmd } from '@/lib/ui/venue-time'
import type { HomeData } from '@/lib/staff/portal-home'
import { Btn, Card, FIELD, Group, hm, hoursWords, Label, Note, send, Sheet, T } from './ui'

const BREAKS = [0, 15, 30, 45, 60]
function BreakPicker({ value, onPick }: { value: number | null; onPick: (n: number) => void }) {
  return <div style={{ display: 'flex', gap: 6 }}>{BREAKS.map(b => <button type="button" key={b} aria-pressed={value === b} onClick={() => onPick(b)} style={{ minHeight: 46, minWidth: 0, padding: 0, flex: 1, borderRadius: 12, fontSize: 15, fontFamily: 'inherit', cursor: 'pointer', background: value === b ? T.deep : '#fff', color: value === b ? '#fff' : T.ink, border: '1px solid ' + (value === b ? T.deep : '#cfd9d3') }}>{b === 0 ? 'None' : b + 'm'}</button>)}</div>
}

export function Clock({ d, onDone }: { d: HomeData; onDone: () => Promise<void> | void }) {
  const { clock, timezone: tz } = d
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [said, setSaid] = useState(''), [out, setOut] = useState(false), [brk, setBrk] = useState<number | null>(null), [fin, setFin] = useState('')
  const [now, setNow] = useState(() => Date.parse(d.now))
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])
  const act = async (action: string, more: Record<string, unknown> = {}) => {
    setBusy(action); setErr(''); setSaid('')
    const r = await send('/api/staff/portal/clock', 'POST', { action, ...more })
    if (r.ok) { setOut(false); setBrk(null); if (action === 'out') setSaid(`Clocked out at ${venueHm(String(r.data.clock_out), tz)}. Your manager approves the hours.`); await onDone() } else setErr(r.error)
    setBusy('')
  }
  const close = useCallback(() => setOut(false), [])
  const mins = clock.since ? Math.max(0, Math.floor((now - Date.parse(clock.since)) / 60_000)) : 0
  const next = d.shifts.find(s => s.start_time.slice(0, 10) === d.today && !s.declined_at)
  const askBreak = clock.break_minutes === 0 && mins > 300
  if (clock.state === 'missed_out') {
    const day = venueYmd(clock.since, tz)
    return (
      <Card accent="#d79a3f">
        <h2 style={{ fontFamily: T.display, fontSize: 24, fontWeight: 600, margin: 0, color: T.ink }}>You didn&apos;t clock out on {venueDay(clock.since, tz, { weekday: 'long' })}</h2>
        <p style={{ fontSize: 15, color: T.muted, margin: '4px 0 0' }}>You started at {venueHm(clock.since, tz)}. When did you finish?</p>
        <Label text="Finish time"><input type="time" value={fin} onChange={e => setFin(e.target.value)} style={FIELD} /></Label>
        <Group text="Break taken"><BreakPicker value={brk} onPick={setBrk} /></Group>
        {/* Earlier than the start means it ran past midnight. */}
        <Btn style={{ width: '100%', marginTop: 16 }} disabled={!fin || brk === null} busy={busy === 'missed_out'} onClick={() => { const past = fin <= venueHm(clock.since, tz); const on = past ? new Date(Date.parse(day + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10) : day; void act('missed_out', { finished_at: `${on}T${fin}`, break_minutes: brk }) }}>Save my finish time</Btn>
        {err && <Note>{err}</Note>}
      </Card>
    )
  }
  return (
    <Card style={clock.state === 'out' ? undefined : { background: T.deep, borderColor: T.deep, color: '#fff' }}>
      {clock.state === 'out' ? (
        <>
          {next && <p style={{ fontSize: 15, color: T.muted, margin: '0 0 12px' }}>You&apos;re on at {hm(next.start_time)} today.</p>}
          <Btn style={{ width: '100%', minHeight: 60, fontSize: 18 }} kind={next ? 'main' : 'soft'} busy={busy === 'in'} onClick={() => void act('in')}>Clock in</Btn>
        </>
      ) : (
        <>
          <div style={{ fontSize: 14.5, opacity: 0.9 }}>{clock.state === 'on_break' ? `On a break since ${venueHm(clock.break_since, tz)}` : `Working since ${venueHm(clock.since, tz)}`}</div>
          <div style={{ fontFamily: T.display, fontSize: 40, fontWeight: 600, lineHeight: 1.1, fontVariantNumeric: 'lining-nums' }}>{hoursWords((clock.state === 'on_break' && clock.break_since ? Math.max(0, Math.floor((now - Date.parse(clock.break_since)) / 60_000)) : mins) / 60)}</div>
          {clock.state === 'working' && clock.break_minutes > 0 && <div style={{ fontSize: 14, opacity: 0.85 }}>{clock.break_minutes} min break taken</div>}
          <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
            {clock.state === 'working'
              ? <><Btn style={{ flex: 1, background: '#fff', color: T.deep, border: 'none' }} busy={busy === 'break_start'} onClick={() => void act('break_start')}>Start break</Btn><Btn style={{ flex: 1, background: 'transparent', color: '#fff', border: '1px solid rgba(255,255,255,.55)' }} busy={busy === 'out'} onClick={() => (askBreak ? setOut(true) : void act('out'))}>Clock out</Btn></>
              : <Btn style={{ flex: 1, background: '#fff', color: T.deep, border: 'none' }} busy={busy === 'break_end'} onClick={() => void act('break_end')}>Back to work</Btn>}
          </div>
        </>
      )}
      {said && <Note tone="good">{said}</Note>}
      {err && <Note>{err}</Note>}
      {out && (
        <Sheet title="Did you take a break?" onClose={close}>
          <p style={{ fontSize: 15, color: T.muted, lineHeight: 1.5, margin: '0 0 12px' }}>You have been on for {hoursWords(mins / 60)} and no break is recorded.</p>
          <BreakPicker value={brk} onPick={setBrk} />
          <Btn style={{ width: '100%', marginTop: 16 }} disabled={brk === null} busy={busy === 'out'} onClick={() => void act('out', { break_minutes: brk })}>Clock out</Btn>
          {err && <Note>{err}</Note>}
        </Sheet>
      )}
    </Card>
  )
}
