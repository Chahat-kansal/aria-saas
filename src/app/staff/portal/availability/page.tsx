'use client'
/**
 * TEAM-8 — when I can't work. The usual week starts on Monday like the roster, each day says exactly what is stored ("From 17:00", not "All day") and,
 * where the manager has to agree, whether it is waiting, approved or declined. A day is set in two taps, with times in four. Each tap on a choice is
 * saved there and then, so there is no page of unsaved days to lose; nothing can be changed until what is stored has loaded.
 */
import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { addDaysYmd } from '@/lib/date-au'
import { cantWords, usualWeek, type UsualDay } from '@/lib/staff/availability-rules'
import { hatchOf, LOOKS } from '@/lib/staff/schedule-look'
import { mondayOf } from '@/lib/staff/schedule-week'
import { loadJson } from '@/lib/ui/load-json'
import { Btn, Card, dayWords, FIELD, Label, Note, PageTop, send, Sheet, T, Title } from '@/components/staff-app/ui'
import WantsCard from './WantsCard'

const URL = '/api/staff/portal/availability', K = LOOKS.board, NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
interface Row { id: string; day_of_week: number | null; specific_date: string | null; unavailable_from: string | null; unavailable_until: string | null; reason: string | null; is_recurring: boolean; status?: string | null }
interface Data { availability: Row[]; asks: boolean; week: 'waiting' | 'declined' | null; standing: Row[]; declined: Row[]; today: string }
type Edit = { k: 'usual'; dow: number } | { k: 'date'; date: string | null }
const TAG: Record<'waiting' | 'approved' | 'declined', { t: string; s: CSSProperties }> = {
  waiting: { t: 'Waiting', s: { color: K.leaveInk, border: `1.5px dashed ${K.leaveInk}` } }, approved: { t: '✓ Approved', s: { color: K.ok, border: `1.5px solid ${K.ok}` } }, declined: { t: '✕ Declined', s: { color: K.over, border: `1.5px solid ${K.over}`, background: K.badSoft } },
}
const Tag = ({ s }: { s: 'waiting' | 'approved' | 'declined' }) => <span data-testid="status-tag" data-status={s} style={{ flexShrink: 0, fontSize: 14, fontWeight: 600, borderRadius: 8, padding: '2px 8px', ...TAG[s].s }}>{TAG[s].t}</span>
const statusOf = (r: Row) => (r.status === 'pending' ? 'waiting' as const : r.status === 'declined' ? 'declined' as const : 'approved' as const)
const plain = (r: Row) => ({ day_of_week: r.day_of_week, unavailable_from: r.unavailable_from, unavailable_until: r.unavailable_until, reason: r.reason ?? '' })

export default function StaffAvailabilityPage() {
  const [d, setD] = useState<Data | null>(null), [failed, setFailed] = useState(false), [edit, setEdit] = useState<Edit | null>(null), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [said, setSaid] = useState(''), [lands, setLands] = useState<string[]>([])
  const load = useCallback(async () => { setFailed(false); try { setD(await loadJson<Data>(URL, { what: 'your days' })) } catch { setFailed(true) } }, [])
  useEffect(() => { void load() }, [load])
  const close = useCallback(() => { setEdit(null); setErr('') }, [])
  const saved = async (r: { ok: boolean; error: string; data: Record<string, unknown> }, words: string) => {
    if (!r.ok) { setErr(r.error); return }
    setLands((r.data.lands_on as string[] | undefined) ?? []); setSaid(r.data.waiting ? 'Sent to your manager. It counts once they say yes.' : words); setEdit(null); setErr(''); await load()
  }
  /** `on` null = can work. The other days go back exactly as they are stored. */
  const setUsual = async (dow: number, on: { from: string; until: string; reason: string } | null, key: string) => {
    if (!d) return
    setBusy(key); setErr('')
    const rest = d.availability.filter(r => r.is_recurring && r.day_of_week !== dow).map(plain)
    await saved(await send(URL, 'POST', { replace_recurring: true, recurring: [...rest, ...(on ? [{ day_of_week: dow, unavailable_from: on.from || null, unavailable_until: on.until || null, reason: on.reason }] : [])] }), 'Saved.'); setBusy('')
  }
  const addDate = async (date: string, on: { from: string; until: string; reason: string }, key: string) => { setBusy(key); setErr(''); await saved(await send(URL, 'POST', { specific_date: date, unavailable_from: on.from || null, unavailable_until: on.until || null, reason: on.reason || null }), 'Saved.'); setBusy('') }
  const remove = async (id: string) => { setBusy(id); setErr(''); await saved(await send(URL, 'DELETE', { id }), 'Taken off.'); setBusy('') }

  const top = <PageTop title="When I can’t work" sub={d?.asks ? 'Your manager agrees to it first. Until then your old days stand.' : 'So you are not rostered or offered those times.'} />
  if (!d) return <div>{top}{failed ? <Card><Note>Your days could not be loaded, so nothing can be changed yet. Check your signal.</Note><Btn style={{ width: '100%', marginTop: 12 }} onClick={() => void load()}>Try again</Btn></Card> : <div aria-busy="true" aria-label="Loading" className="animate-pulse">{[0, 1, 2, 3, 4, 5, 6].map(i => <div key={i} style={{ height: 54, borderRadius: 12, background: 'rgba(45,82,64,.08)', marginBottom: 8 }} />)}</div>}</div>

  const usual = usualWeek({ standing: d.standing, asked: d.week === 'waiting' ? d.availability.filter(r => r.is_recurring) : null, declined: d.declined, asks: d.asks }), dates = d.availability.filter(r => !r.is_recurring && r.specific_date && r.specific_date >= d.today).sort((a, b) => a.specific_date!.localeCompare(b.specific_date!))
  const monday = mondayOf(d.today), cells = Array.from({ length: 28 }, (_, i) => addDaysYmd(monday, i))
  return (
    <div>
      {top}
      {failed && <div style={{ marginBottom: 14 }}><Note tone="warn">This could not be loaded again, so it may be out of date. <button type="button" onClick={() => void load()} style={{ minHeight: 44, background: 'none', border: 'none', color: 'inherit', font: 'inherit', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer' }}>Try again</button></Note></div>}
      {said && <div style={{ marginBottom: 14 }}><Note tone="good">{said}</Note></div>}
      {lands.length > 0 && <div style={{ marginBottom: 14 }}><Note tone="warn"><b>You are already rostered on {lands.join(', ')}.</b> This does not take you off {lands.length === 1 ? 'that shift' : 'those shifts'}. Open <a href="/staff/portal/schedule" style={{ color: 'inherit', fontWeight: 700 }}>My roster</a> and tap “I can’t” on {lands.length === 1 ? 'it' : 'each one'}, so your manager can find cover.</Note></div>}

      <Title>My usual week</Title>
      <Card style={{ padding: '2px 14px' }}>{usual.map((u, i) => <button key={u.dow} type="button" data-testid="usual-day" data-dow={u.dow} data-words={u.words ?? 'can'} data-status={u.status ?? undefined} disabled={!!busy} onClick={() => { setSaid(''); setEdit({ k: 'usual', dow: u.dow }) }}
        style={{ display: 'block', width: '100%', minHeight: 56, padding: '8px 0', border: 'none', borderTop: i ? '1px solid ' + T.line : 'none', background: 'none', font: 'inherit', textAlign: 'left', cursor: 'pointer', color: T.ink }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}><span style={{ fontSize: 16, fontWeight: 600, width: 96, flexShrink: 0 }}>{NAMES[u.dow]}</span><span style={{ flex: 1, minWidth: 0, fontSize: 15 }}>{u.words === null ? <span style={{ color: T.muted }}>Can work</span> : <span style={{ display: 'inline-block', padding: '5px 9px', background: hatchOf(K), border: `1px solid ${K.rim}`, fontWeight: 600 }}>{says(u)}</span>}</span>{u.status ? <Tag s={u.status} /> : <span aria-hidden style={{ color: T.muted, fontSize: 18 }}>›</span>}</span>
        {u.note && <span style={{ display: 'block', fontSize: 14, color: T.muted, lineHeight: 1.4, marginTop: 4 }}>{u.note}</span>}
      </button>)}</Card>

      <Title>One-off dates</Title>
      <Card>
        <p style={{ margin: '0 0 8px', fontSize: 15, color: T.ink, lineHeight: 1.45 }}>Tap a date you can’t work.</p>
        <div aria-hidden style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0,1fr))', fontSize: 14, color: T.muted, textAlign: 'center' }}>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => <span key={x}>{x}</span>)}</div>
        <div role="group" aria-label="The next four weeks" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0,1fr))', gap: 3, marginTop: 4 }}>{cells.map(c => { const r = dates.find(x => x.specific_date === c), s = r ? statusOf(r) : null, over = c < d.today, word = !r || s === 'declined' ? null : cantWords(r) === 'All day' ? 'Can’t' : 'Part'
          return <button key={c} type="button" data-testid="one-off-day" data-day={c} disabled={over || !!busy} aria-label={`${dayWords(c, { weekday: 'long', day: 'numeric', month: 'long' })}${r ? `, can’t work: ${cantWords(r)}, ${TAG[s!].t.replace(/^\W+/, '')}` : ''}`} onClick={() => { setSaid(''); setEdit({ k: 'date', date: c }) }}
            style={{ minHeight: 50, minWidth: 0, padding: 0, borderRadius: word ? 0 : 8, border: c === d.today ? `2px solid ${K.accent}` : word ? `1px ${s === 'waiting' ? 'dashed' : 'solid'} ${s === 'waiting' ? K.leaveInk : K.rim}` : '1px solid ' + T.line, background: word && s !== 'waiting' ? hatchOf(K) : K.paper, color: over ? K.muted : K.text, font: 'inherit', fontSize: 15, lineHeight: 1.2, cursor: over ? 'default' : 'pointer', opacity: over ? .5 : 1 }}><b style={{ display: 'block', fontWeight: 600 }}>{Number(c.slice(8, 10))}</b>{word && <span style={{ fontSize: 14 }}>{word}</span>}</button> })}</div>
        <Btn kind="soft" style={{ width: '100%', marginTop: 12 }} disabled={!!busy} onClick={() => { setSaid(''); setEdit({ k: 'date', date: null }) }}>A later date</Btn>
      </Card>
      {dates.length > 0 && <Card style={{ marginTop: 12, padding: '2px 14px' }}>{dates.map((r, i) => <div key={r.id} data-testid="one-off" data-day={r.specific_date} data-words={cantWords(r)} data-status={d.asks ? statusOf(r) : undefined} style={{ padding: '10px 0', borderTop: i ? '1px solid ' + T.line : 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><span style={{ flex: 1, minWidth: 0, fontSize: 15.5, color: T.ink, lineHeight: 1.4 }}><b>{dayWords(r.specific_date!)}</b><br />{cantWords(r)}{r.reason ? `. ${r.reason}` : ''}</span>{d.asks && <Tag s={statusOf(r)} />}<Btn kind="plain" style={{ minHeight: 44, padding: '0 12px', fontSize: 14 }} busy={busy === r.id} disabled={!!busy} aria-label={`Take off ${dayWords(r.specific_date!)}`} onClick={() => void remove(r.id)}>Take off</Btn></div>
        {d.asks && statusOf(r) !== 'approved' && <p style={{ margin: '4px 0 0', fontSize: 14, color: T.muted, lineHeight: 1.4 }}>{statusOf(r) === 'waiting' ? 'It does not count until your manager says yes.' : 'Your manager said no, so you can still be rostered.'}</p>}
      </div>)}</Card>}
      {err && !edit && <Note>{err}</Note>}

      <div style={{ marginTop: 24 }}><WantsCard /></div>
      {edit && <EditSheet key={edit.k === 'usual' ? edit.dow : edit.date ?? 'later'} edit={edit} d={d} busy={busy} err={err} onClose={close} onUsual={setUsual} onDate={addDate} />}
    </div>
  )
}
const says = (u: UsualDay) => (u.words === 'All day' ? 'Can’t work' : `Can’t: ${u.words!.replace(/^[FU]/, c => c.toLowerCase())}`)

function EditSheet({ edit, d, busy, err, onClose, onUsual, onDate }: { edit: Edit; d: Data; busy: string; err: string; onClose: () => void; onUsual: (dow: number, on: { from: string; until: string; reason: string } | null, key: string) => Promise<void>; onDate: (date: string, on: { from: string; until: string; reason: string }, key: string) => Promise<void> }) {
  const was = edit.k === 'usual' ? d.availability.find(r => r.is_recurring && r.day_of_week === edit.dow) : undefined, part = was && cantWords(was) !== 'All day'
  const [date, setDate] = useState(edit.k === 'date' ? edit.date ?? '' : ''), [from, setFrom] = useState(part && was.unavailable_from && !was.unavailable_from.startsWith('00:00') ? was.unavailable_from.slice(0, 5) : ''), [until, setUntil] = useState(part && was.unavailable_until && !was.unavailable_until.startsWith('23:59') ? was.unavailable_until.slice(0, 5) : ''), [reason, setReason] = useState(was?.reason ?? '')
  const go = (on: { from: string; until: string; reason: string } | null, key: string) => void (edit.k === 'usual' ? onUsual(edit.dow, on, key) : on && onDate(date, on, key)), blank = edit.k === 'date' && !date
  return (
    <Sheet title={edit.k === 'usual' ? `Every ${NAMES[edit.dow]}` : date && edit.date ? dayWords(date, { weekday: 'long', day: 'numeric', month: 'long' }) : 'A later date'} onClose={onClose}>
      {edit.k === 'date' && !edit.date && <Label text="Which date?"><input type="date" value={date} min={d.today} onChange={e => setDate(e.target.value)} style={FIELD} /></Label>}
      <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
        <Btn disabled={!!busy || blank} busy={busy === 'all'} onClick={() => go({ from: '', until: '', reason }, 'all')}>Can’t work all day</Btn>
        {edit.k === 'usual' && was && <Btn kind="soft" disabled={!!busy} busy={busy === 'can'} onClick={() => go(null, 'can')}>I can work {NAMES[edit.dow]}s</Btn>}
      </div>
      <h3 style={{ fontSize: 16, fontWeight: 700, color: T.ink, margin: '22px 0 0' }}>Or only part of the day</h3>
      <p style={{ fontSize: 14, color: T.muted, margin: '2px 0 0', lineHeight: 1.45 }}>Can’t work from, until, or both. Leave one empty for the rest of the day.</p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}><Label text="Can’t from"><input type="time" value={from} onChange={e => setFrom(e.target.value)} style={FIELD} /></Label><Label text="Can’t until"><input type="time" value={until} onChange={e => setUntil(e.target.value)} style={FIELD} /></Label></div>
      <Btn style={{ width: '100%', marginTop: 12 }} disabled={(!from && !until) || !!busy || blank} busy={busy === 'part'} onClick={() => go({ from, until, reason }, 'part')}>Save these times</Btn>
      <Label text="Why (optional)"><input value={reason} onChange={e => setReason(e.target.value.slice(0, 200))} placeholder="Class, second job, family" style={FIELD} /></Label>
      {err && <Note>{err}</Note>}
    </Sheet>
  )
}
