'use client'
/** TEAM-1 — one of my shifts: when, who with, what to do, and the three honest answers (yes, can't, could someone else). */
import { useCallback, useEffect, useState } from 'react'
import type { OwnShift } from '@/lib/staff/portal'
import { Btn, Card, dayWords, FIELD, Group, hm, Note, send, Sheet, T, whenWords } from './ui'

interface Mate { id: string; name: string; busy: string | null; swaps: Array<{ id: string; start: string; end: string; role: string | null }> }
const REASONS = ["I'm sick", 'Family needs me', 'I have something else on', 'I need the rest']

export function MyShift({ s, today, mates, onDone, big, asked }: { s: OwnShift; today: string; mates?: string[]; onDone: () => void; big?: boolean; asked?: boolean }) {
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [open, setOpen] = useState(false)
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
  const state = s.declined_at ? 'no' : s.confirmed_by_staff ? 'yes' : 'ask'
  const close = useCallback(() => setOpen(false), [])
  return (
    <Card accent={state === 'yes' ? T.sage : state === 'no' ? T.red : '#d79a3f'}>
      <div style={{ fontSize: 14, color: T.muted, fontWeight: 500 }}>{whenWords(s.start_time, today)}</div>
      <div style={{ fontFamily: T.display, fontSize: big ? 34 : 25, fontWeight: 600, color: T.ink, lineHeight: 1.15, marginTop: 2, fontVariantNumeric: 'lining-nums' }}>{hm(s.start_time)} – {hm(s.end_time)}</div>
      <div style={{ fontSize: 14.5, color: T.ink, marginTop: 5, lineHeight: 1.5 }}>
        {[s.site_name, s.role, s.parts?.length ? null : s.area_name, s.break_minutes && !s.parts?.length ? `${s.break_minutes} min break${s.break_at ? ` at ${s.break_at}` : ''}` : null].filter(Boolean).join(', ')}
        {s.parts?.length ? <span style={{ display: 'block', marginTop: 4 }}>{s.parts.map(p => `${p.from} to ${p.to}, ${p.kind === 'break' ? 'break' : p.area ?? 'work'}`).join('. ')}</span> : null}
        {mates?.length ? <span style={{ display: 'block', color: T.muted }}>With {mates.join(', ')}</span> : null}
        {s.notes ? <span style={{ display: 'block', marginTop: 4 }}>{s.notes}</span> : null}
      </div>
      {s.by_aria && <p style={{ margin: '8px 0 0', fontSize: 14, color: T.muted, lineHeight: 1.45 }}>{s.by_aria === 'auto' ? 'Aria, the roster software, made and published this week.' : 'Aria, the roster software, drafted this. Your manager published it.'} <a href={`/staff/portal/chat?about=${encodeURIComponent(`my shift on ${dayWords(s.start_time)}, ${hm(s.start_time)} to ${hm(s.end_time)}`)}`} style={{ color: T.deep, fontWeight: 600, display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>Ask someone about it</a></p>}
      {s.moved_from && <Note tone="warn">This moved. It was {dayWords(s.moved_from.start)} {hm(s.moved_from.start)}–{hm(s.moved_from.end)}.</Note>}
      {s.tasks.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>Jobs for this shift</div>
          {s.tasks.map(t => {
            const done = ticks[t.id] ?? !!t.done_at
            return <label key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 46, fontSize: 15, color: done ? T.muted : T.ink, textDecoration: done ? 'line-through' : 'none' }}><input type="checkbox" checked={done} onChange={e => void tick(t.id, e.target.checked)} style={{ width: 22, height: 22, accentColor: T.deep, flexShrink: 0 }} />{t.title}</label>
          })}
        </div>
      )}
      {!s.can_answer ? null : state === 'ask' ? (
        <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
          <Btn style={{ flex: 1 }} busy={busy === 'yes'} onClick={() => void reply('yes', { answer: 'confirm' }).then(ok => ok && onDone())}>I&apos;ll be there</Btn>
          <Btn style={{ flex: 1 }} kind="plain" onClick={() => setOpen(true)}>I can&apos;t</Btn>
        </div>
      ) : state === 'yes' ? (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 10 }}>
          <span style={{ color: T.deep, fontWeight: 600, fontSize: 15 }}>✓ Confirmed</span>
          <button type="button" onClick={() => setOpen(true)} style={{ minHeight: 44, border: 'none', background: 'none', color: T.muted, fontSize: 14, textDecoration: 'underline', cursor: 'pointer', fontFamily: 'inherit', padding: '0 2px' }}>{asked ? 'Asked the team' : 'Swap or change'}</button>
        </div>
      ) : (
        <div style={{ marginTop: 10 }}>
          {s.marked_off ? <Note tone="warn">Your manager has marked you off this shift{s.decline_reason ? `: ${s.decline_reason}` : ''}. Talk to them if that is wrong.</Note> : <><Note tone="warn">You told your manager you can&apos;t do this one{s.decline_reason ? `: ${s.decline_reason}` : ''}. It is still yours until they find someone.</Note>
          <Btn style={{ width: '100%', marginTop: 10 }} kind="soft" busy={busy === 'yes'} onClick={() => void reply('yes', { answer: 'confirm' }).then(ok => ok && onDone())}>I can do it after all</Btn></>}
        </div>
      )}
      {err && <Note>{err}</Note>}
      {open && <CantSheet s={s} onClose={close} onDecline={reason => reply('no', { answer: 'decline', reason })} onDone={() => { setOpen(false); onDone() }} />}
    </Card>
  )
}

function CantSheet({ s, onClose, onDecline, onDone }: { s: OwnShift; onClose: () => void; onDecline: (reason: string) => Promise<boolean>; onDone: () => void }) {
  const [mates, setMates] = useState<Mate[] | null | 'failed'>(null), [why, setWhy] = useState(''), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [ok, setOk] = useState('')
  useEffect(() => {
    let gone = false
    fetch(`/api/staff/portal/requests?shift_id=${encodeURIComponent(s.shift_id)}`).then(r => (r.ok ? r.json() : Promise.reject(new Error()))).then((d: { people: Mate[] }) => { if (!gone) setMates(d.people) }).catch(() => { if (!gone) setMates('failed') })
    return () => { gone = true }
  }, [s.shift_id])
  const ask = async (key: string, body: Record<string, unknown>, said: string) => {
    setBusy(key); setErr('')
    const r = await send('/api/staff/portal/requests', 'POST', { shift_id: s.shift_id, message: why || null, ...body })
    setBusy('')
    if (r.ok) setOk(said); else setErr(r.error)
  }
  const free = Array.isArray(mates) ? mates.filter(m => !m.busy) : [], swaps = Array.isArray(mates) ? mates.filter(m => m.swaps.length) : []
  if (ok) return <Sheet title="Asked" onClose={onDone}><p style={{ fontSize: 15.5, lineHeight: 1.5, color: T.ink }}>{ok} The shift is still yours until your manager approves it.</p><Btn style={{ width: '100%', marginTop: 14 }} onClick={onDone}>Done</Btn></Sheet>
  return (
    <Sheet title={`${dayWords(s.start_time)}, ${hm(s.start_time)}–${hm(s.end_time)}`} onClose={onClose}>
      <Group text="What's come up?">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
          {REASONS.map(r => <button type="button" key={r} onClick={() => setWhy(r)} aria-pressed={why === r} style={{ minHeight: 44, padding: '0 14px', borderRadius: 22, fontSize: 14.5, fontFamily: 'inherit', cursor: 'pointer', background: why === r ? T.deep : '#fff', color: why === r ? '#fff' : T.ink, border: '1px solid ' + (why === r ? T.deep : '#cfd9d3') }}>{r}</button>)}
        </div>
        <input value={why} onChange={e => setWhy(e.target.value)} maxLength={200} aria-label="Reason in your own words" placeholder="Or in your own words" style={FIELD} />
      </Group>
      <Btn style={{ width: '100%', marginTop: 12 }} disabled={!why.trim()} busy={busy === 'no'} onClick={async () => { setBusy('no'); const saved = await onDecline(why); setBusy(''); if (saved) onDone(); else setErr('That did not save. Please try again.') }}>Tell my manager I can&apos;t</Btn>
      <h3 style={{ fontSize: 15, fontWeight: 600, color: T.ink, margin: '24px 0 4px' }}>Or find someone yourself</h3>
      {mates === null && <p style={{ fontSize: 14.5, color: T.muted }}>Checking who is free…</p>}
      {mates === 'failed' && <Note>Could not check who is free. Close this and try again.</Note>}
      {Array.isArray(mates) && (
        <>
          {free.length > 0 && <Btn kind="soft" style={{ width: '100%', marginTop: 8 }} busy={busy === 'all'} onClick={() => void ask('all', { kind: 'offer' }, 'Everyone who is free that day can see it now.')}>Offer it to everyone free ({free.length})</Btn>}
          {free.map(m => <Btn key={m.id} kind="plain" style={{ width: '100%', marginTop: 8, textAlign: 'left' }} busy={busy === m.id} onClick={() => void ask(m.id, { kind: 'offer', target_id: m.id }, `${m.name} has been asked.`)}>Ask {m.name} to take it</Btn>)}
          {swaps.map(m => m.swaps.map(w => <Btn key={w.id} kind="plain" style={{ width: '100%', marginTop: 8, textAlign: 'left' }} busy={busy === w.id} onClick={() => void ask(w.id, { kind: 'swap', their_shift_id: w.id }, `${m.name} has been asked to swap.`)}>Swap with {m.name}: {dayWords(w.start)} {hm(w.start)}–{hm(w.end)}</Btn>))}
          {!free.length && !swaps.length && <p style={{ fontSize: 14.5, color: T.muted, lineHeight: 1.5 }}>Nobody else is free then. Tell your manager and they will sort it out.</p>}
        </>
      )}
      {err && <Note>{err}</Note>}
    </Sheet>
  )
}
