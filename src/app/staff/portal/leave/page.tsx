'use client'
/** TEAM-8 (bars 13 and 14) — a staff member's leave: what they have, what a request would use before it is sent, and taking one back. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Btn, Card, dayWords, Empty, Failed, FIELD, fs, Group, hoursWords, Label, Note, PageTop, send, Sheet, Skeleton, T, Title, useLoad } from '@/components/staff-app/ui'
import { timedFetch } from '@/lib/staff/timed-fetch'
import type { LeavePreview } from '@/lib/staff/leave-ask'

interface Mine {
  id: string; leave_type: string; start_date: string; end_date: string; days_taken: number; status: string; notes: string | null
  part: { from: string; to: string } | null; declined_because: string | null; cancel_asked: { on: string; why: string | null } | null; can_cancel: 'now' | 'ask' | null
}
interface Balance { leave_type: string; remaining_days: number; built_up_hours?: number | null; as_at: string }
interface Data { leave: Mine[]; balances: Balance[]; today: string; casual: boolean }
const KINDS = [['annual', 'Annual leave'], ['sick', 'Sick leave'], ['personal', 'Carer’s leave'], ['compassionate', 'Compassionate leave'], ['unpaid', 'Unpaid leave'], ['other', 'Something else']] as const
const WORDS: Record<string, string> = { ...Object.fromEntries(KINDS), sick: 'Sick and carer’s leave', personal: 'Sick and carer’s leave', long_service: 'Long service leave', parental: 'Parental leave', other: 'Leave' }
const STATE: Record<string, [string, string, string]> = { pending: ['Waiting for an answer', T.amberTint, T.amber], approved: ['Approved', T.tint, T.deep], declined: ['Declined', T.redTint, T.red], cancelled: ['Cancelled', T.up, T.muted] }
const days = (n: number) => `${+n.toFixed(2)} ${+n.toFixed(2) === 1 ? 'day' : 'days'}`
const span = (a: string, b: string) => (a === b ? dayWords(a) : `${dayWords(a)} to ${dayWords(b)}`)
const EMPTY = { leave_type: 'annual', start_date: '', end_date: '', notes: '', part: false, part_from: '', part_to: '' }

export default function StaffLeavePage() {
  const { state, data: d, stale, reload } = useLoad<Data>('/api/staff/portal/leave'), [asking, setAsking] = useState(false), [said, setSaid] = useState('')
  const live = d?.leave.filter(l => l.status === 'pending' || (l.status === 'approved' && l.end_date >= d.today)) ?? [], past = d?.leave.filter(l => !live.includes(l)) ?? []
  return (
    <div>
      <PageTop title="Leave" sub="Ask for time off, see what you have left, and follow your requests." />
      {state === 'loading' && <Skeleton blocks={[48, 96, 120]} />}
      {state === 'denied' && <Empty title="You are signed out">Sign in again to see your leave.</Empty>}
      {(state === 'failed' || stale) && <div style={{ marginBottom: 14 }}><Failed what="Your leave" onTry={() => void reload()}>{d ? 'What is below may be out of date. Check your signal.' : undefined}</Failed></div>}
      {d && <>
        <Btn data-testid="leave-ask" style={{ width: '100%' }} onClick={() => { setSaid(''); setAsking(true) }}>Ask for leave</Btn>
        {said && <Note tone="good">{said}</Note>}
        <Title>What you have left today</Title>
        <Card>
          {d.balances.length ? d.balances.map((b, i) => <p key={b.leave_type} data-testid="leave-balance" data-leave-type={b.leave_type} data-days={b.remaining_days} style={{ margin: i ? '10px 0 0' : 0, fontSize: fs(15.5), color: T.ink, lineHeight: 1.45 }}><b>{days(b.remaining_days)}</b> of {(WORDS[b.leave_type] ?? 'leave').toLowerCase()}</p>)
            : <p style={{ margin: 0, fontSize: fs(15), color: T.ink, lineHeight: 1.5 }}>{d.casual ? 'Casual staff do not build up paid leave. You can still ask for time off here.' : 'Your balance has not been set up yet. Ask your manager.'}</p>}
          {d.balances.length > 0 && <p style={{ margin: '10px 0 0', fontSize: fs(14), color: T.muted, lineHeight: 1.45 }}>Approved leave has already been taken off. It builds up as you work.</p>}
        </Card>
        <Title>Waiting and coming up</Title>
        {live.length ? <div style={{ display: 'grid', gap: 12 }}>{live.map(l => <Request key={l.id} l={l} onDone={m => { setSaid(m); void reload() }} />)}</div> : <Empty title="No leave waiting or coming up" />}
        {past.length > 0 && <><Title>Before</Title><div style={{ display: 'grid', gap: 12 }}>{past.map(l => <Request key={l.id} l={l} onDone={m => { setSaid(m); void reload() }} />)}</div></>}
      </>}
      {asking && d && <AskSheet today={d.today} onClose={() => setAsking(false)} onSent={() => { setAsking(false); setSaid('Sent. Your manager will answer, and you will be told here.'); void reload() }} />}
    </div>
  )
}

function Request({ l, onDone }: { l: Mine; onDone: (said: string) => void }) {
  const [sure, setSure] = useState(false), [why, setWhy] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [words, bg, ink] = STATE[l.status] ?? STATE.pending
  const go = async () => {
    setBusy(true); setErr('')
    const r = await send('/api/staff/portal/leave', 'PATCH', { id: l.id, why }); setBusy(false)
    if (r.ok) { setSure(false); onDone(r.data.cancelled ? 'Cancelled. Your manager no longer sees it.' : 'Your manager has been asked to cancel it. It stands until they answer.') } else setErr(r.error)
  }
  return (
    <Card accent={ink}><div data-testid="leave-request" data-id={l.id} data-status={l.status}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
        <b style={{ fontSize: fs(16), color: T.ink }}>{WORDS[l.leave_type] ?? 'Leave'}</b><span style={{ background: bg, color: ink, borderRadius: 10, padding: '4px 10px', fontSize: fs(14), fontWeight: 600 }}>{words}</span>
      </div>
      <p style={{ margin: '6px 0 0', fontSize: fs(15), color: T.ink, lineHeight: 1.45 }}>{span(l.start_date, l.end_date)}{l.part ? `, ${l.part.from} to ${l.part.to}` : ''}. Uses {days(l.days_taken)}.</p>
      {l.notes && <p style={{ margin: '4px 0 0', fontSize: fs(14.5), color: T.muted, lineHeight: 1.45 }}>You wrote: “{l.notes}”</p>}
      {l.status === 'declined' && <Note tone="warn">{l.declined_because ? `Your manager said: “${l.declined_because}”` : 'No reason was given. Ask your manager.'}</Note>}
      {l.cancel_asked && <Note tone="warn">You asked your manager to cancel this. It stands until they answer.</Note>}
      {l.can_cancel && !sure && <Btn kind="plain" data-testid="leave-cancel" style={{ marginTop: 12 }} onClick={() => setSure(true)}>{l.can_cancel === 'now' ? 'Cancel this request' : 'Ask to cancel'}</Btn>}
      {sure && <div style={{ marginTop: 12 }}>
        {l.can_cancel === 'ask' && <Label text="Why (your manager sees this)"><input value={why} onChange={e => setWhy(e.target.value)} maxLength={200} style={FIELD} /></Label>}
        <div style={{ display: 'flex', gap: 10, marginTop: 12 }}><Btn kind="warn" busy={busy} data-testid="leave-cancel-yes" style={{ flex: 1 }} onClick={() => void go()}>{l.can_cancel === 'now' ? 'Yes, cancel it' : 'Send'}</Btn><Btn kind="plain" disabled={busy} style={{ flex: 1 }} onClick={() => setSure(false)}>Keep it</Btn></div>
      </div>}
      {err && <Note>{err}</Note>}
    </div></Card>
  )
}

function AskSheet({ today, onClose, onSent }: { today: string; onClose: () => void; onSent: () => void }) {
  const [f, setF] = useState(EMPTY), [p, setP] = useState<LeavePreview | null>(null), [looking, setLooking] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false), turn = useRef(0)
  const set = (x: Partial<typeof EMPTY>) => setF(o => { const n = { ...o, ...x }; if (x.start_date && (!n.end_date || n.end_date < x.start_date)) n.end_date = x.start_date; if (n.start_date !== n.end_date) n.part = false; return n })
  const { leave_type, start_date, end_date, part, part_from, part_to } = f, ready = !!start_date && !!end_date && (!part || (!!part_from && !!part_to))
  const look = useCallback(async () => {
    const mine = ++turn.current; setP(null); setErr('')
    if (!ready) { setLooking(false); return }
    setLooking(true)
    const q = new URLSearchParams({ type: leave_type, from: start_date, to: end_date, ...(part ? { part_from, part_to } : {}) })
    try {
      const r = await timedFetch('/api/staff/portal/leave/preview?' + q), j = await r.json() as LeavePreview & { error?: string }
      if (mine !== turn.current) return
      if (r.ok) setP(j); else setErr(r.status < 500 && j.error ? j.error : 'What this would use could not be worked out. Try again.')
    } catch { if (mine === turn.current) setErr('No connection. Check your signal and try again.') }
    if (mine === turn.current) setLooking(false)
  }, [ready, leave_type, start_date, end_date, part, part_from, part_to])
  useEffect(() => { const t = setTimeout(() => void look(), 300); return () => clearTimeout(t) }, [look])
  const go = async () => {
    setBusy(true); setErr('')
    const r = await send('/api/staff/portal/leave', 'POST', { leave_type, start_date, end_date, notes: f.notes, ...(part ? { part_from, part_to } : {}) }); setBusy(false)
    if (r.ok) onSent(); else setErr(r.error)   // what they typed stays
  }
  const line = { margin: '6px 0 0', fontSize: fs(15), color: T.ink, lineHeight: 1.45 } as const, b = p?.balance
  return (
    <Sheet title="Ask for leave" onClose={onClose}>
      <Label text="Kind of leave"><select value={leave_type} onChange={e => set({ leave_type: e.target.value })} style={FIELD}>{KINDS.map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select></Label>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 12 }}>
        <Label text="First day"><input type="date" value={start_date} onChange={e => set({ start_date: e.target.value })} style={FIELD} data-testid="leave-from" /></Label>
        <Label text="Last day"><input type="date" value={end_date} min={start_date || undefined} onChange={e => set({ end_date: e.target.value })} style={FIELD} data-testid="leave-to" /></Label>
      </div>
      {start_date && start_date === end_date && <Group text="How much of the day"><div style={{ display: 'flex', gap: 10 }}>{([[false, 'All day'], [true, 'Part of it']] as const).map(([v, w]) => <Btn key={w} kind={part === v ? 'main' : 'plain'} aria-pressed={part === v} style={{ flex: 1 }} onClick={() => set({ part: v })}>{w}</Btn>)}</div></Group>}
      {part && <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 12 }}><Label text="From"><input type="time" value={part_from} onChange={e => set({ part_from: e.target.value })} style={FIELD} /></Label><Label text="To"><input type="time" value={part_to} onChange={e => set({ part_to: e.target.value })} style={FIELD} /></Label></div>}
      <Label text="Note for your manager (you can leave this empty)"><input value={f.notes} onChange={e => set({ notes: e.target.value })} maxLength={300} style={FIELD} /></Label>
      {looking && <p role="status" style={{ ...line, color: T.muted, marginTop: 14 }}>Working out what this uses…</p>}
      {p && <div data-testid="leave-preview" data-hours={p.hours ?? 'unknown'} data-days={p.days} data-balance-today={b?.today ?? 'none'} data-balance-then={b?.then ?? 'none'} data-shifts={p.shifts.length} style={{ marginTop: 16, padding: 14, borderRadius: 10, background: T.tint }}>
        <b style={{ fontSize: fs(16), color: T.ink }}>{p.hours == null ? `Uses about ${days(p.days)}` : `Uses ${hoursWords(p.hours)} of leave, ${days(p.days)}`}</b>
        {p.words.map(w => <p key={w} style={{ ...line, fontSize: fs(14.5), color: T.muted }}>{w}</p>)}
        {b && <><p style={line}>You have <b>{days(b.today)}</b> today.</p><p style={line}>On {dayWords(start_date)} you would have <b>{days(b.then)}</b>, and <b>{days(b.after)}</b> after this leave.</p>
          <p style={{ ...line, fontSize: fs(14.5), color: T.muted }}>{b.waiting > 0 ? `That counts ${days(b.waiting)} you have already asked for. ` : ''}{b.builds_up ? 'It includes what should build up by then.' : 'What builds up by then is not known, so it is left out.'}</p></>}
        {p.no_balance && <p style={line}>{p.no_balance}</p>}
        <p style={line}>{p.shifts.length ? `${p.shifts.length === 1 ? 'One shift' : `${p.shifts.length} shifts`} would need cover: ${p.shifts.slice(0, 5).map(s => `${dayWords(s.start)} ${s.start.slice(11, 16)}`).join(', ')}${p.shifts.length > 5 ? ' and more' : ''}.` : start_date >= today ? 'You have no published shifts in that time.' : ''}</p>
        {!p.enough && <Note tone="warn">You would not have enough. Ask for fewer days, or talk to your manager.</Note>}
      </div>}
      {err && <Note>{err}</Note>}
      <Btn busy={busy} disabled={!ready || looking} data-testid="leave-send" style={{ width: '100%', marginTop: 16 }} onClick={() => void go()}>Send request</Btn>
    </Sheet>
  )
}
