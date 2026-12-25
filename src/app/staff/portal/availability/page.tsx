'use client'
/**
 * TEAM-8 — when I can't work. The usual week starts on Monday like the roster, each day says exactly what is stored ("From 5 pm", not "All day") and,
 * where the manager has to agree, whether it is waiting, approved or declined. A day or a date is two taps: open it, save it. Each save goes there and
 * then, so there is no page of unsaved days to lose. Nothing can be changed until what is stored has loaded, and a save names the stored rows this
 * screen was showing, so the server can refuse to remove anything else.
 */
import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { addDaysYmd } from '@/lib/date-au'
import { cantWords, MOVED, usualWeek, type UsualDay } from '@/lib/staff/availability-rules'
import { mondayOf } from '@/lib/staff/schedule-week'
import { readOr } from '@/lib/staff/timed-fetch'
import { Btn, Card, DayStrip, dayWords, Failed, FIELD, fs, Label, LinkBtn, Note, PageTop, send, Sheet, Skeleton, T, Title } from '@/components/staff-app/ui'
import WantsCard from './WantsCard'

const URL = '/api/staff/portal/availability', NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
interface Row { id: string; day_of_week: number | null; specific_date: string | null; unavailable_from: string | null; unavailable_until: string | null; reason: string | null; is_recurring: boolean; status?: string | null }
interface Data { availability: Row[]; asks: boolean; week: 'waiting' | 'declined' | null; standing: Row[]; declined: Row[]; today: string; seen: string[] }
interface Times { from: string; until: string; reason: string }
type Edit = { k: 'usual'; dow: number } | { k: 'date'; date: string }
const TAG: Record<'waiting' | 'approved' | 'declined', { t: string; s: CSSProperties }> = {
  waiting: { t: '… Waiting', s: { color: T.leaveInk, border: '1.5px dashed ' + T.leaveInk } }, approved: { t: '✓ Approved', s: { color: T.deep, border: '1.5px solid ' + T.deep } }, declined: { t: '✕ Declined', s: { color: T.red, border: '1.5px solid ' + T.red, background: T.redTint } },
}
const Tag = ({ s }: { s: keyof typeof TAG }) => <span data-testid="status-tag" data-status={s} style={{ flexShrink: 0, fontSize: fs(14), fontWeight: 600, borderRadius: 8, padding: '2px 8px', ...TAG[s].s }}>{TAG[s].t}</span>
const statusOf = (r: Row) => (r.status === 'pending' ? 'waiting' as const : r.status === 'declined' ? 'declined' as const : 'approved' as const)
const low = (w: string) => w.replace(/^[FU]/, c => c.toLowerCase()), says = (w: string) => (w === 'All day' ? 'Can’t work all day' : `Can’t work ${low(w)}`)
/** What the two time boxes hold. Midnight to midnight is the whole day, so both are empty. */
const box = (r: Pick<Row, 'unavailable_from' | 'unavailable_until'> | undefined) => ({ from: r?.unavailable_from && !r.unavailable_from.startsWith('00:00') ? r.unavailable_from.slice(0, 5) : '', until: r?.unavailable_until && !/^(23:59|24:00)/.test(r.unavailable_until) ? r.unavailable_until.slice(0, 5) : '' })
const Cant = ({ children }: { children: string }) => <span style={{ display: 'inline-block', padding: '5px 9px', background: T.hatch, border: '1px solid ' + T.rim, fontWeight: 600 }}>{children}</span>

export default function StaffAvailabilityPage() {
  const [d, setD] = useState<Data | null>(null), [failed, setFailed] = useState(false), [edit, setEdit] = useState<Edit | null>(null), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [said, setSaid] = useState(''), [lands, setLands] = useState<string[]>([])
  const load = useCallback(async () => {
    const j = await readOr<Data>(URL)
    if (!j || !Array.isArray(j.availability)) { setFailed(true); return }
    // An answer kept from before this page has no `today`: the phone's own date stands in for it.
    setD({ ...j, today: j.today ?? new Date().toLocaleDateString('en-CA'), standing: j.standing ?? [], declined: j.declined ?? [], seen: j.seen ?? j.availability.filter(r => r.is_recurring).map(r => r.id) }); setFailed(false)
  }, [])
  useEffect(() => { void load() }, [load])
  const close = useCallback(() => { setEdit(null); setErr('') }, [])
  const saved = async (r: { ok: boolean; error: string; data: Record<string, unknown> }, words: string) => {
    if (!r.ok) { setErr(r.error); if (r.error === MOVED) await load(); return }
    setLands((r.data.lands_on as string[] | undefined) ?? []); setSaid(r.data.waiting ? 'Sent to your manager. It counts once they say yes.' : words); setEdit(null); setErr(''); await load()
  }
  /** `on` null = can work. The other days are named as untouched, so the server puts them back exactly as they are stored. */
  const setUsual = async (dow: number, on: Times | null) => {
    if (!d) return
    setBusy(on ? 'save' : 'can'); setErr('')
    const others = d.availability.filter(r => r.is_recurring && r.day_of_week !== dow), once = others.filter((r, i) => others.findIndex(x => x.day_of_week === r.day_of_week) === i)
    await saved(await send(URL, 'POST', {
      replace_recurring: true, seen: d.seen, untouched: once.map(r => r.day_of_week),
      recurring: [...once.map(r => ({ day_of_week: r.day_of_week, unavailable_from: r.unavailable_from, unavailable_until: r.unavailable_until, reason: r.reason ?? '' })), ...(on ? [{ day_of_week: dow, unavailable_from: on.from || null, unavailable_until: on.until || null, reason: on.reason }] : [])],
    }), 'Saved.')
    setBusy('')
  }
  const addDate = async (date: string, on: Times) => { setBusy('save'); setErr(''); await saved(await send(URL, 'POST', { specific_date: date, unavailable_from: on.from || null, unavailable_until: on.until || null, reason: on.reason || null }), 'Saved.'); setBusy('') }
  const remove = async (id: string) => { setBusy(id); setErr(''); await saved(await send(URL, 'DELETE', { id }), 'Taken off.'); setBusy('') }
  const start = (e: Edit) => { setSaid(''); setErr(''); setEdit(e) }

  // A failed read never shows days that can be changed: nobody knows what is stored.
  if (!d || failed) return <div><PageTop title="When I can’t work" />{failed ? <Failed what="Your days" onTry={() => void load()}>Check your signal. Nothing has been changed, and nothing can be until they load.</Failed> : <Skeleton blocks={[54, 54, 54, 54, 54, 54, 54]} />}</div>

  const weekly = d.availability.filter(r => r.is_recurring), usual = usualWeek({ standing: d.standing.length || d.asks ? d.standing : weekly, asked: d.week === 'waiting' ? weekly : null, declined: d.declined, asks: d.asks }), dates = d.availability.filter(r => !r.is_recurring && r.specific_date && r.specific_date >= d.today).sort((a, b) => a.specific_date!.localeCompare(b.specific_date!))
  const monday = mondayOf(d.today), weeks = [0, 1, 2, 3].map(w => Array.from({ length: 7 }, (_, i) => addDaysYmd(monday, w * 7 + i)))
  return (
    <div>
      <PageTop title="When I can’t work" sub={d.asks ? 'Your manager agrees to it first. Until then your old days stand.' : 'So you are not rostered or offered those times.'} />
      {said && <div style={{ marginBottom: 14 }}><Note tone="good">{said}</Note></div>}
      {lands.length > 0 && <div style={{ marginBottom: 14 }}><Note tone="warn"><b>You are already rostered on {lands.join(', ')}.</b> This does not take you off {lands.length === 1 ? 'that shift' : 'those shifts'}. Tap “I can’t” on {lands.length === 1 ? 'it' : 'each one'} so your manager can find cover.</Note><LinkBtn kind="soft" href="/staff/portal/schedule" style={{ width: '100%', marginTop: 8 }}>Open my roster</LinkBtn></div>}

      <Title>My usual week</Title>
      <Card style={{ padding: '2px 14px' }}>{usual.map((u, i) => { const t = box(weekly.find(r => r.day_of_week === u.dow))
        return <button key={u.dow} type="button" data-testid="avail-day" data-dow={u.dow} data-from={u.state === 'part' ? t.from : ''} data-until={u.state === 'part' ? t.until : ''} data-state={u.state} data-status={u.status ?? undefined} disabled={!!busy} onClick={() => start({ k: 'usual', dow: u.dow })}
          style={{ display: 'block', width: '100%', minHeight: 56, padding: '8px 0', border: 'none', borderTop: i ? '1px solid ' + T.line : 'none', background: 'none', fontFamily: 'inherit', textAlign: 'start', cursor: 'pointer', color: T.ink }}>
          <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 10px' }}><span style={{ fontSize: fs(16), fontWeight: 600, width: '6rem', flexShrink: 0 }}>{NAMES[u.dow]}</span><span style={{ flex: '1 1 7rem', minWidth: 0, fontSize: fs(15) }}>{u.words === null ? <span style={{ color: T.muted }}>Can work</span> : <Cant>{says(u.words)}</Cant>}</span>{u.status ? <Tag s={u.status} /> : <span aria-hidden="true" style={{ color: T.muted, fontSize: fs(18) }}>›</span>}</span>
          {u.note && <span style={{ display: 'block', fontSize: fs(14.5), color: T.muted, lineHeight: 1.4, marginTop: 4 }}>{u.note}</span>}
        </button> })}</Card>

      <Title>One-off dates</Title>
      <Card>
        <Btn data-testid="avail-add-date" style={{ width: '100%' }} disabled={!!busy} onClick={() => start({ k: 'date', date: '' })}>Add a date</Btn>
        <p style={{ margin: '14px 0 8px', fontSize: fs(15), color: T.ink, lineHeight: 1.45 }}>Or tap one in the next four weeks.</p>
        {weeks.map(w => <DayStrip key={w[0]} today={d.today} label={`Week of ${dayWords(w[0], { day: 'numeric', month: 'long' })}`} onPick={c => { if (c >= d.today && !busy) start({ k: 'date', date: c }) }}
          days={w.map(c => { const r = dates.find(x => x.specific_date === c && statusOf(x) !== 'declined'), wait = r && statusOf(r) === 'waiting', all = r && cantWords(r) === 'All day'
            return { date: c, kind: r && !wait ? 'cant' : 'off', open: wait ? 'asked' : r ? undefined : 'not_out', dim: c < d.today, word: c < d.today ? '–' : !r ? '+' : all ? 'Can’t' : 'Part', say: `${dayWords(c, { weekday: 'long', day: 'numeric', month: 'long' })}${c < d.today ? ', gone' : r ? `, ${low(says(cantWords(r)))}${wait ? ', waiting for your manager' : ''}` : ', add this date'}` } })} />)}
      </Card>
      {dates.length > 0 && <Card style={{ marginTop: 12, padding: '2px 14px' }}>{dates.map((r, i) => { const t = box(r)
        return <div key={r.id} data-testid="avail-one-off" data-day={r.specific_date!} data-from={t.from} data-until={t.until} data-status={d.asks ? statusOf(r) : undefined} style={{ padding: '10px 0', borderTop: i ? '1px solid ' + T.line : 'none' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 10px' }}><span style={{ flex: '1 1 9rem', minWidth: 0, fontSize: fs(15.5), color: T.ink, lineHeight: 1.4 }}><b>{dayWords(r.specific_date!, { weekday: 'long', day: 'numeric', month: 'short' })}</b><br />{says(cantWords(r))}{r.reason ? <>, <span translate="no">{r.reason}</span></> : ''}</span>{d.asks && <Tag s={statusOf(r)} />}<Btn kind="plain" style={{ padding: '0 12px' }} aria-label={`Take off ${dayWords(r.specific_date!)}`} disabled={!!busy} busy={busy === r.id} onClick={() => void remove(r.id)}>Take off</Btn></div>
        </div> })}</Card>}
      {err && !edit && <Note>{err}</Note>}

      <WantsCard />
      {edit && <EditSheet key={edit.k === 'usual' ? edit.dow : edit.date} edit={edit} d={d} usual={edit.k === 'usual' ? usual.find(u => u.dow === edit.dow) : undefined} busy={busy} err={err} onClose={close} onUsual={setUsual} onDate={addDate} />}
    </div>
  )
}

function EditSheet({ edit, d, usual, busy, err, onClose, onUsual, onDate }: { edit: Edit; d: Data; usual?: UsualDay; busy: string; err: string; onClose: () => void; onUsual: (dow: number, on: Times | null) => Promise<void>; onDate: (date: string, on: Times) => Promise<void> }) {
  const had = edit.k === 'usual' ? d.availability.filter(r => r.is_recurring && r.day_of_week === edit.dow) : [], was = box(had[0])
  const [date, setDate] = useState(edit.k === 'date' ? edit.date : ''), [from, setFrom] = useState(was.from), [until, setUntil] = useState(was.until), [reason, setReason] = useState(had[0]?.reason ?? ''), all = !from && !until
  const go = () => void (edit.k === 'usual' ? onUsual(edit.dow, { from, until, reason }) : onDate(date, { from, until, reason }))
  return (
    <Sheet title={edit.k === 'usual' ? `Every ${NAMES[edit.dow]}` : edit.date ? dayWords(edit.date, { weekday: 'long', day: 'numeric', month: 'long' }) : 'A date I can’t work'} onClose={onClose}>
      {edit.k === 'date' && !edit.date && <Label text="Which date?"><input data-testid="avail-date" type="date" value={date} min={d.today} onChange={e => setDate(e.target.value)} style={FIELD} /></Label>}
      {had.length > 1 && <Note tone="warn">Stored now: {low(says(usual?.words ?? ''))}. Saving here keeps one stretch only.</Note>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(8.5rem, 1fr))', gap: 10 }}><Label text="Can’t work from"><input data-testid="avail-from" type="time" value={from} onChange={e => setFrom(e.target.value)} style={FIELD} /></Label><Label text="Until"><input data-testid="avail-until" type="time" value={until} onChange={e => setUntil(e.target.value)} style={FIELD} /></Label></div>
      <p style={{ fontSize: fs(14.5), color: T.muted, margin: '6px 0 0', lineHeight: 1.45 }}>Both empty is the whole day. Only a start is from then on.</p>
      <Label text="Why (optional)"><input value={reason} onChange={e => setReason(e.target.value.slice(0, 200))} style={FIELD} /></Label>
      <Btn data-testid={edit.k === 'usual' ? 'avail-save' : 'avail-date-save'} style={{ width: '100%', marginTop: 16 }} disabled={!!busy || (edit.k === 'date' && !date)} busy={busy === 'save'} onClick={go}>{all ? 'Save: can’t work all day' : `Save: ${low(says(cantWords({ unavailable_from: from || null, unavailable_until: until || null }))).replace(/^C/, 'c')}`}</Btn>
      {edit.k === 'usual' && had.length > 0 && <Btn kind="plain" style={{ width: '100%', marginTop: 10 }} disabled={!!busy} busy={busy === 'can'} onClick={() => void onUsual(edit.dow, null)}>I can work {NAMES[edit.dow]}s</Btn>}
      {err && <Note>{err}</Note>}
    </Sheet>
  )
}
