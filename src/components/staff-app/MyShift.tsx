'use client'
/** TEAM-1 — one of my shifts: when, who with, what to do, and the three honest answers (yes, can't, could someone else). */
import { useCallback, useEffect, useState } from 'react'
import type { OwnShift } from '@/lib/staff/portal'
import type { MyAsk } from '@/lib/staff/my-asks'
import { loadJson } from '@/lib/ui/load-json'
import { Btn, Card, dayWords, FIELD, fs, Group, hm, Label, Note, Own, send, Sheet, ShiftBar, T, whenWords } from './ui'
import { sayTimes } from '@/lib/staff/clock-words'
import { around, HERE } from './around'
import { useWords } from './words'

interface Mate { id: string; name: string; busy: string | null; swaps: Array<{ id: string; start: string; end: string; role: string | null }> }
/** Shown in the person's language, sent to the manager in English. */
const REASONS = ['I’m sick', 'Family needs me', 'I have something else on', 'I need the rest'] as const

/** "Waiting for Ben." */
export function Waits({ ask }: { ask: MyAsk }) {
  const { w } = useWords()
  return ask.stage === 'owner' ? <>{w('Waiting for your manager.')}</> : ask.waiting_for === 'someone who is free' ? <>{w('Waiting for someone who is free.')}</> : around(w('Waiting for {name}.', { name: HERE }), ask.waiting_for)
}
type Way = 'cant' | 'offer' | 'swap'
const line: React.CSSProperties = { fontSize: fs(15), color: T.ink, lineHeight: 1.5 }
export function MyShift({ s, today, mates, onDone, ask, allMates }: { s: OwnShift; today: string; mates?: string[]; onDone: () => void; /** What they have asked about THIS shift, while it waits. */ ask?: MyAsk | null; allMates?: boolean }) {
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [open, setOpen] = useState<Way | null>(null)
  const { w, day, times, clock } = useWords(), when = whenWords(s.start_time, today), [everyone, setEveryone] = useState(false), few = allMates || everyone ? mates?.length ?? 0 : Math.min(6, mates?.length ?? 0)
  const [ticks, setTicks] = useState<Record<string, boolean>>({})
  const reply = async (what: string, body: Record<string, unknown>) => {
    setBusy(what); setErr('')
    const r = await send('/api/staff/portal/schedule', 'POST', { week_start: s.week_start, shift_id: s.shift_id, ...body })
    setBusy('')
    if (!r.ok) setErr(r.error)
    return r.ok
  }
  const tick = async (id: string, done: boolean) => {
    setTicks(t => ({ ...t, [id]: done }))
    if (!(await reply('task', { answer: 'task', task_id: id, done }))) setTicks(t => ({ ...t, [id]: !done }))
  }
  const over = s.start_time.slice(0, 10) < today, state = s.declined_at ? 'no' : s.confirmed_by_staff ? 'yes' : 'ask'
  const close = useCallback(() => setOpen(null), []), can = s.can_answer && !over, yes = () => void reply('yes', { answer: 'confirm' }).then(ok => ok && onDone())
  const facts = [s.role && s.role !== s.area_name ? <Own key="r">{s.role}</Own> : null, s.site_name ? <Own key="s">{s.site_name}</Own> : null, s.break_minutes && !s.parts?.length ? (s.break_at ? w('{n} min break at {time}', { n: s.break_minutes, time: clock(s.break_at) }) : w('{n} min break', { n: s.break_minutes })) : null].filter(Boolean)
  return (
    <Card>
      <div style={{ fontSize: fs(15), color: T.ink, fontWeight: 600, marginBottom: 6 }}>{when === 'Today' || when === 'Tomorrow' ? w(when) : day(s.start_time, { weekday: 'long', day: 'numeric', month: 'short' })}</div>
      <ShiftBar start={s.start_time} end={s.end_time} area={s.parts?.length ? null : s.area_name} off={s.marked_off ? w('Marked off') : state === 'no' ? w('You can’t') : null} />
      <div style={{ ...line, marginTop: 8 }}>
        {facts.map((x, i) => <span key={i}>{i ? ', ' : ''}{x}</span>)}
        {s.parts?.length ? <span style={{ display: 'block' }}>{s.parts.map((p, i) => <span key={i}>{i ? '. ' : ''}{p.kind !== 'break' && p.area ? around(w('{from} to {to}, {what}', { from: clock(p.from), to: clock(p.to), what: HERE }), p.area) : w('{from} to {to}, {what}', { from: clock(p.from), to: clock(p.to), what: w(p.kind === 'break' ? 'break' : 'work') })}</span>)}</span> : null}
        {mates?.length ? <span style={{ display: 'block', color: T.muted }}>{around(w('With {names}', { names: HERE }), mates.slice(0, few).join(', '))}{few < mates.length && <> <button type="button" data-testid="everyone-on" onClick={() => setEveryone(true)} style={{ minHeight: 44, padding: 0, background: 'none', border: 'none', font: 'inherit', fontWeight: 600, color: T.deep, textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}>{w('and {n} more', { n: mates.length - few })}</button></>}</span> : null}
        {s.notes ? <span style={{ display: 'block', marginTop: 4 }}><Own>{s.notes}</Own></span> : null}
      </div>
      {s.by_aria && <p style={{ margin: '8px 0 0', fontSize: fs(14), color: T.muted, lineHeight: 1.45 }}>{s.by_aria === 'auto' ? w('Aria, the roster software, made and published this week.') : w('Aria, the roster software, drafted this. Your manager published it.')} <a href={`/staff/portal/chat?about=${encodeURIComponent(`my shift on ${dayWords(s.start_time)}, ${sayTimes('en', hm(s.start_time), hm(s.end_time))}`)}`} style={{ color: T.deep, fontWeight: 600, display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>{w('Ask someone about it')}</a></p>}
      {s.moved_from && <Note tone="warn">{w('This moved. It was {was}.', { was: `${day(s.moved_from.start)}, ${times(s.moved_from.start, s.moved_from.end)}` })}</Note>}
      {s.tasks.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: fs(14.5), fontWeight: 600, color: T.ink }}>{w('Jobs for this shift')}</div>
          {s.tasks.map(t => {
            const done = ticks[t.id] ?? !!t.done_at
            return <label key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 46, fontSize: fs(15), color: done ? T.muted : T.ink, textDecoration: done ? 'line-through' : 'none' }}><input type="checkbox" data-testid="shift-job" data-task-id={t.id} checked={done} onChange={e => void tick(t.id, e.target.checked)} style={{ width: 22, height: 22, accentColor: T.deep, flexShrink: 0 }} /><span translate="no">{t.title}</span></label>
          })}
        </div>
      )}
      {ask && !over && (
        <div data-testid="request-waiting" data-request-id={ask.id} data-on={ask.stage === 'owner' ? 'manager' : 'colleague'} data-shift-id={s.shift_id}>
          <Note tone="warn">{w(ask.kind === 'swap' ? 'You asked to swap this.' : 'You offered this one.')} <Waits ask={ask} /> {w('It is yours until your manager says yes.')}</Note>
          <Btn kind="plain" style={{ width: '100%', marginTop: 8 }} busy={busy === 'back'} onClick={async () => { setBusy('back'); setErr(''); const r = await send('/api/staff/portal/requests', 'PATCH', { id: ask.id, answer: 'withdraw' }); setBusy(''); if (r.ok) onDone(); else setErr(r.error) }}>{w('Take it back')}</Btn>
        </div>
      )}
      {can && state === 'no' && <>{s.marked_off ? <Note tone="warn">{w('Your manager has marked you off this shift. Talk to them if that is wrong.')}{s.decline_reason ? <> <Own>{s.decline_reason}</Own></> : null}</Note> : <><Note tone="warn">{w('You told your manager you can’t do this one. It is still yours until they find someone.')}{s.decline_reason ? <> {(REASONS as readonly string[]).includes(s.decline_reason.replace("'", '’')) ? w(s.decline_reason.replace("'", '’') as typeof REASONS[number]) : <Own>{s.decline_reason}</Own>}</> : null}</Note>
        <Btn style={{ width: '100%', marginTop: 10 }} kind="soft" busy={busy === 'yes'} onClick={yes}>{w('I can do it after all')}</Btn></>}</>}
      {can && state === 'ask' && <Btn style={{ width: '100%', marginTop: 14 }} busy={busy === 'yes'} onClick={yes}>{w('I’ll be there')}</Btn>}
      {can && state === 'yes' && <p style={{ margin: '10px 0 0', color: T.deep, fontWeight: 600, fontSize: fs(15) }}>✓ {w('Confirmed')}</p>}
      {can && state !== 'no' && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        <Btn data-testid="shift-cant" kind="plain" style={third} onClick={() => setOpen('cant')}>{w('I can’t')}</Btn>
        {!ask && <><Btn data-testid="shift-offer" kind="plain" style={third} onClick={() => setOpen('offer')}>{w('Offer it')}</Btn><Btn data-testid="shift-swap" kind="plain" style={third} onClick={() => setOpen('swap')}>{w('Swap it')}</Btn></>}
      </div>}
      {err && <Note>{err}</Note>}
      {open && <CantSheet s={s} way={open} onWay={setOpen} asked={!!ask} onClose={close} onDecline={reason => reply('no', { answer: 'decline', reason })} onDone={() => { setOpen(null); onDone() }} />}
    </Card>
  )
}
const third: React.CSSProperties = { flex: '1 1 5.5rem', padding: '0 8px' }

/** Three questions, one sheet each: why can't you, who could take it, who would swap. */
function CantSheet({ s, way, onWay, asked, onClose, onDecline, onDone }: { s: OwnShift; way: Way; onWay: (w: Way) => void; asked: boolean; onClose: () => void; onDecline: (reason: string) => Promise<boolean>; onDone: () => void }) {
  const [mates, setMates] = useState<Mate[] | null | 'failed'>(null), [turn, setTurn] = useState(0), [why, setWhy] = useState(''), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [ok, setOk] = useState('')
  const looking = way !== 'cant', { w, day, times } = useWords()
  useEffect(() => {
    if (!looking) return
    let gone = false; setMates(null)
    loadJson<{ people: Mate[] }>(`/api/staff/portal/requests?shift_id=${encodeURIComponent(s.shift_id)}`, { what: 'who is free' }).then(d => { if (!gone) setMates(d.people) }).catch(() => { if (!gone) setMates('failed') })
    return () => { gone = true }
  }, [s.shift_id, looking, turn])
  const ask = async (key: string, body: Record<string, unknown>, said: string) => {
    setBusy(key); setErr('')
    const r = await send('/api/staff/portal/requests', 'POST', { shift_id: s.shift_id, message: why || null, ...body })
    setBusy('')
    if (r.ok) setOk(said); else setErr(r.error)
  }
  const tell = async (reason: string, key = reason) => { setBusy(key); setErr(''); const saved = await onDecline(reason); setBusy(''); if (saved) onDone(); else setErr('That did not save. Please try again.') }
  const free = Array.isArray(mates) ? mates.filter(m => !m.busy) : [], swaps = Array.isArray(mates) ? mates.filter(m => m.swaps.length) : [], n = way === 'offer' ? free.length : swaps.length
  if (ok) return <Sheet title={w('Asked')} onClose={onDone}><p style={line}>{ok} {w('The shift is still yours until your manager approves it.')}</p><Btn style={{ width: '100%', marginTop: 14 }} onClick={onDone}>{w('Done')}</Btn></Sheet>
  const when = `${day(s.start_time)}, ${times(s.start_time, s.end_time)}`, wide: React.CSSProperties = { width: '100%', marginTop: 8, padding: '8px 14px', textAlign: 'start', lineHeight: 1.35 }
  return (
    <Sheet title={w(way === 'cant' ? 'Can’t work it?' : way === 'offer' ? 'Who could take it?' : 'Who would swap?')} onClose={onClose}>
      <p style={{ ...line, margin: 0 }}>{when}</p>
      {way === 'cant' ? <>
        {/* TEAM-8 — the reason is the button: two taps from the shift to the manager. It can be taken back from the shift. */}
        <Group text={w('Tap why. Your manager is told straight away.')}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(8.5rem, 1fr))', gap: 8, marginBottom: 14 }}>
            {REASONS.map(r => <Btn key={r} data-testid="cant-reason" data-reason={r} kind="soft" style={{ padding: '6px 10px', lineHeight: 1.25 }} busy={busy === r} disabled={!!busy} onClick={() => void tell(r.replace('’', "'"), r)}>{w(r)}</Btn>)}
          </div>
        </Group>
        <Label text={w('Or in your own words')}><input value={why} onChange={e => setWhy(e.target.value)} maxLength={200} style={FIELD} /></Label>
        <Btn style={{ width: '100%', marginTop: 8 }} disabled={!why.trim() || !!busy} busy={busy === 'own'} onClick={() => void tell(why, 'own')}>{w('Tell my manager')}</Btn>
        {!asked && <Btn kind="plain" style={{ width: '100%', marginTop: 20 }} disabled={!!busy} onClick={() => onWay('offer')}>{w('Find someone to take it instead')}</Btn>}
      </> : <>
        <p style={{ fontSize: fs(14.5), color: T.muted, lineHeight: 1.45, margin: '6px 0 0' }}>{w('Only people who are free, do this job and stay inside the rules are here. It stays yours until your manager says yes.')}</p>
        {mates === null && <p role="status" style={{ ...line, color: T.muted }}>{w('Checking who is free…')}</p>}
        {mates === 'failed' && <div data-testid="load-failed" role="alert" style={{ marginTop: 12 }}><p style={{ ...line, margin: '0 0 8px' }}>{w('{what} could not be loaded.', { what: w('Who is free') })}</p><Btn data-testid="try-again" style={{ width: '100%' }} onClick={() => setTurn(t => t + 1)}>{w('Try again')}</Btn></div>}
        {n > 0 && <Label text={w('A word to go with it (optional)')}><input value={why} onChange={e => setWhy(e.target.value)} maxLength={200} style={FIELD} /></Label>}
        {way === 'offer' && <>
          {free.map(m => <Btn key={m.id} data-testid="cover-person" data-staff-id={m.id} kind="plain" style={wide} disabled={!!busy} busy={busy === m.id} onClick={() => void ask(m.id, { kind: 'offer', target_id: m.id }, w('{name} has been asked.', { name: m.name }))}>{around(w('Ask {name} to take it', { name: HERE }), m.name)}</Btn>)}
          {free.length > 1 && <Btn kind="soft" style={{ width: '100%', marginTop: 8 }} disabled={!!busy} busy={busy === 'all'} onClick={() => void ask('all', { kind: 'offer' }, w('Everyone who is free then can see it now.'))}>{w('Offer it to all {n} of them', { n: free.length })}</Btn>}
        </>}
        {way === 'swap' && swaps.map(m => m.swaps.map(x => <Btn key={x.id} data-testid="cover-person" data-staff-id={m.id} data-shift-id={x.id} kind="plain" style={wide} disabled={!!busy} busy={busy === x.id} onClick={() => void ask(x.id, { kind: 'swap', their_shift_id: x.id }, w('{name} has been asked to swap.', { name: m.name }))}><Own>{m.name}</Own>: {day(x.start)}, {times(x.start, x.end)}</Btn>))}
        {Array.isArray(mates) && !n && <p style={{ ...line, color: T.muted }}>{w(way === 'offer' ? 'Nobody else who does this job is free then.' : 'Nobody has a shift you could swap for this one.')} {w('Tell your manager and they will sort it out.')}</p>}
        {Array.isArray(mates) && <Btn kind="plain" style={{ width: '100%', marginTop: 20 }} disabled={!!busy} onClick={() => onWay(!n ? 'cant' : way === 'offer' ? 'swap' : 'offer')}>{w(!n ? 'Tell my manager I can’t' : way === 'offer' ? 'Swap it instead' : 'Offer it instead')}</Btn>}
      </>}
      {err && <Note>{err}</Note>}
    </Sheet>
  )
}
