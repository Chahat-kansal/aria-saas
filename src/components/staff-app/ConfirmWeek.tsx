'use client'
/** TEAM-7 job 8, TEAM-8 bar 16 — on the staff member's own phone, under a week that has ended: "These hours are right", or "Something is wrong" with the day, the right times and why. */
import { useState } from 'react'
import { useWords } from './words'
import { Btn, FIELD, Group, Label, Note, send, Sheet } from './ui'

export function ConfirmWeek({ week, confirmed, onDone, ready = true, why, onWrong }: { week: string; confirmed: boolean; onDone: () => void; /** Every shift has a finish. */ ready?: boolean; /** Said when it is not ready. */ why?: string; onWrong?: () => void }) {
  const { w } = useWords(), [busy, setBusy] = useState(false), [no, setNo] = useState('')
  const go = async () => {
    setBusy(true); setNo('')
    const r = await send('/api/staff/portal/timesheets/confirm', 'POST', { week_start: week })
    setBusy(false)
    if (r.ok) onDone(); else setNo(r.error)
  }
  return (
    <div style={{ marginTop: 14 }}>
      {confirmed && <Note tone="good">{w('You said these hours are right.')}</Note>}
      {!ready && why && <Note tone="warn">{why}</Note>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
        {!confirmed && ready && <Btn data-testid="timecard-confirm" data-week={week} data-state="waiting" busy={busy} style={{ flex: '1 1 11rem' }} onClick={() => void go()}>{w('These hours are right')}</Btn>}
        {onWrong && <Btn kind="plain" data-testid="timecard-wrong" data-week={week} disabled={busy} style={{ flex: '1 1 11rem' }} onClick={onWrong}>{w('Something is wrong')}</Btn>}
      </div>
      {no && <Note>{no}</Note>}
    </div>
  )
}

export interface WrongDay { day: string; sheets: Array<{ id: string; in: string; out: string | null; break_min: number }>; rostered: Array<{ start: string; end: string; break_min: number }> }
/** `days` are the days of the week that have come. Which day, the right times (filled in with what is on record), and why. */
export function WrongHours({ days, onClose, onSent }: { days: WrongDay[]; onClose: () => void; onSent: () => void }) {
  const { w, day: say, clock } = useWords(), [day, setDay] = useState(''), [sheet, setSheet] = useState(''), [start, setStart] = useState(''), [finish, setFinish] = useState(''), [brk, setBrk] = useState(''), [why, setWhy] = useState(''), [busy, setBusy] = useState(false), [no, setNo] = useState('')
  const at = days.find(d => d.day === day), missing = !!at && !at.sheets.length
  const fill = (s: WrongDay['sheets'][number] | undefined, r?: WrongDay['rostered'][number]) => { setSheet(s?.id ?? ''); setStart(s?.in ?? r?.start ?? ''); setFinish(s ? s.out ?? '' : r?.end ?? ''); setBrk(String(s?.break_min ?? r?.break_min ?? 0)) }
  const pick = (d: WrongDay) => { setDay(d.day); setNo(''); fill(d.sheets.length === 1 ? d.sheets[0] : undefined, d.sheets.length ? undefined : d.rostered[0]) }
  const go = async () => {
    setBusy(true); setNo('')
    const r = await send('/api/staff/portal/timesheets/wrong', 'POST', { day, ...(sheet ? { sheet_id: sheet } : {}), start, finish, break_minutes: brk === '' ? null : Number(brk), why })
    setBusy(false)
    if (r.ok) onSent(); else setNo(r.error)   // what they typed stays
  }
  const half = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(8rem, 1fr))', gap: 12 } as const
  return (
    <Sheet title={w('Something is wrong')} onClose={onClose}>
      <Group text={w('Which day?')}><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{days.map(d => <Btn key={d.day} kind={day === d.day ? 'main' : 'plain'} aria-pressed={day === d.day} data-day={d.day} style={{ minHeight: 44, padding: '0 12px' }} onClick={() => pick(d)}>{say(d.day)}</Btn>)}</div></Group>
      {at && at.sheets.length > 1 && <Group text={w('Which one?')}><div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{at.sheets.map(s => <Btn key={s.id} kind={sheet === s.id ? 'main' : 'plain'} aria-pressed={sheet === s.id} style={{ minHeight: 44 }} onClick={() => fill(s)}>{s.out ? w('{from} to {to}', { from: clock(s.in), to: clock(s.out) }) : `${clock(s.in)}, ${w('No finish time')}`}</Btn>)}</div></Group>}
      {at && (missing || sheet) && <>
        {missing && <Note tone="warn">{w('There is no record of you working that day. Put in the times you worked.')}</Note>}
        <div style={half}><Label text={w('The right start')}><input type="time" value={start} onChange={e => setStart(e.target.value)} style={FIELD} data-testid="wrong-start" /></Label><Label text={w('The right finish')}><input type="time" value={finish} onChange={e => setFinish(e.target.value)} style={FIELD} data-testid="wrong-finish" /></Label></div>
        <Label text={w('Break, in minutes')}><input inputMode="numeric" value={brk} onChange={e => setBrk(e.target.value.replace(/\D/g, '').slice(0, 3))} style={FIELD} data-testid="wrong-break" /></Label>
        <Label text={w('What is wrong, in a few words')}><input value={why} maxLength={300} onChange={e => setWhy(e.target.value)} placeholder={w('I forgot to clock out')} style={FIELD} data-testid="wrong-why" /></Label>
        <Btn busy={busy} disabled={why.trim().length < 3 || (missing && (!start || !finish))} data-testid="wrong-send" style={{ width: '100%', marginTop: 16 }} onClick={() => void go()}>{w('Send to my manager')}</Btn>
        <Note tone="good">{w('Your hours do not change until your manager looks at this. You will be told what they did.')}</Note>
      </>}
      {no && <Note>{no}</Note>}
    </Sheet>
  )
}
