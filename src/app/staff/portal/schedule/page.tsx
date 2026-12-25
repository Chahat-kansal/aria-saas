'use client'
/**
 * TEAM-8 — my roster, by week and by month: four weeks back and four ahead. A strip of seven days says work, leave, can't work or off by shape and
 * word; a tap on any day opens it. The weeks still to come keep every shift as a card with its own answer, as before.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { askFor } from '@/lib/staff/my-asks'
import { weekHours, weekName, type MyDay, type MyWeek } from '@/lib/staff/my-days'
import type { MyRoster } from '@/lib/staff/my-roster'
import { loadJson } from '@/lib/ui/load-json'
import { CalendarCard } from '@/components/staff-app/CalendarCard'
import { DayMark } from '@/components/staff-app/DayMark'
import { MyShift } from '@/components/staff-app/MyShift'
import { Btn, Card, dayWords, Note, PageTop, Sheet, T } from '@/components/staff-app/ui'

const seven = { display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 2 } as const
const monthOf = (ymd: string) => ymd.slice(0, 7), stepMonth = (m: string, n: number) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7)

export default function StaffSchedulePage() {
  const [d, setD] = useState<MyRoster | null>(null), [failed, setFailed] = useState(false), [view, setView] = useState<'week' | 'month'>('week'), [before, setBefore] = useState(false), [month, setMonth] = useState(''), [open, setOpen] = useState<string | null>(null)
  const load = useCallback(async () => {
    setFailed(false)
    try { setD(await loadJson<MyRoster>('/api/staff/portal/schedule?view=roster', { what: 'your roster' })) } catch { setFailed(true) }
  }, [])
  useEffect(() => { void load() }, [load])
  const close = useCallback(() => setOpen(null), []), done = () => { setOpen(null); void load() }
  const days = useMemo(() => new Map((d?.weeks ?? []).flatMap(w => w.days.map(x => [x.date, x] as const))), [d])
  const hoursOf = (w: MyWeek) => (w.out ? weekHours(w.hours) : 'not out yet')
  const strip = (w: MyWeek) => d && <div style={seven} role="group" aria-label={`Week of ${dayWords(w.monday, { day: 'numeric', month: 'long' })}, day by day`}>{w.days.map(x => <DayMark key={x.date} d={x} shifts={d.shifts} head today={d.today} onOpen={setOpen} />)}</div>
  const opened: MyDay | undefined = open ? days.get(open) : undefined

  return (
    <div>
      <PageTop title="My roster" sub="Four weeks back and four ahead. Tap a day to see it." />
      {failed && <Card style={{ marginBottom: 14 }}><Note>{d ? 'Your roster could not be loaded again, so this may be out of date.' : 'Your roster could not be loaded. Check your signal.'}</Note><Btn style={{ width: '100%', marginTop: 12 }} onClick={() => void load()}>Try again</Btn></Card>}
      {!d && !failed && <div aria-busy="true" aria-label="Loading" className="animate-pulse">{[1, 2, 3].map(i => <div key={i} style={{ height: 150, borderRadius: 18, background: 'rgba(45,82,64,.08)', marginBottom: 14 }} />)}</div>}
      {d && <>
        <div role="group" aria-label="Week or month" style={{ display: 'flex', gap: 8, marginBottom: 16 }}>{([['week', 'Week'], ['month', 'Month']] as const).map(([v, t]) => <Btn key={v} kind={view === v ? 'main' : 'plain'} aria-pressed={view === v} style={{ flex: 1, minHeight: 44 }} onClick={() => { setView(v); setMonth(m => m || monthOf(d.today)) }}>{t}</Btn>)}</div>
        {view === 'week' ? <>
          {!before && <Btn kind="soft" style={{ width: '100%', marginBottom: 18 }} onClick={() => setBefore(true)}>Show the four weeks before</Btn>}
          {d.weeks.filter(w => before || w.monday >= d.monday).map(w => {
            const mine = d.shifts.filter(s => w.days.some(x => x.shift_ids.includes(s.shift_id))), coming = mine.filter(s => s.start_time.slice(0, 10) >= d.today), left = +coming.filter(s => !s.marked_off).reduce((t, s) => t + s.hours, 0).toFixed(2), past = w.monday < d.monday
            return (
              <section key={w.monday} data-testid="my-week" data-week={w.monday} data-hours={w.out ? w.hours : 'not-out'} style={{ marginBottom: 28 }}>
                <h2 style={{ fontSize: 17, fontWeight: 700, color: T.ink, margin: '0 2px' }}>{weekName(w.monday, d.monday)}</h2>
                <p style={{ fontSize: 15, color: T.ink, margin: '2px 2px 8px', lineHeight: 1.4 }}>Week of {dayWords(w.monday, { day: 'numeric', month: 'long' })}: <b>{hoursOf(w)}</b>{w.monday === d.monday && w.hours - left > .01 ? `, ${left > .01 ? weekHours(left) : 'none'} still to come` : ''}</p>
                {strip(w)}
                {!past && w.out && !coming.length && <p style={{ fontSize: 15, color: T.muted, margin: '10px 2px 0' }}>{mine.length ? 'No more shifts for you this week.' : 'No shifts for you in this week.'}</p>}
                {!past && <div style={{ display: 'grid', gap: 12, marginTop: coming.length ? 12 : 0 }}>{coming.map(s => <MyShift key={s.shift_id} s={s} today={d.today} mates={d.with[s.shift_id]} ask={askFor(d.asks, s.shift_id)} onDone={() => void load()} />)}</div>}
              </section>
            )
          })}
        </> : <Month month={month} d={d} days={days} onMonth={setMonth} onOpen={setOpen} />}
      </>}
      {d && <CalendarCard />}
      {d && opened && <Sheet title={dayWords(opened.date, { weekday: 'long', day: 'numeric', month: 'long' })} onClose={close}>
        <div data-testid="my-day-open" data-day={opened.date} data-kind={opened.kind}>
          {!opened.shift_ids.length && <p style={{ fontSize: 16, lineHeight: 1.5, color: T.ink, margin: '4px 0 0' }}>{opened.kind === 'leave' ? 'You are on leave.' : opened.kind === 'asked' ? 'You asked for leave. Your manager has not answered yet.' : opened.kind === 'cant' ? 'You are not on. This is a day you said you can’t work.' : opened.kind === 'not_out' ? 'The roster for this week is not out yet.' : 'You are off.'}</p>}
          {opened.also.map(x => <p key={x} style={{ fontSize: 15, lineHeight: 1.5, color: T.muted, margin: '6px 0 0' }}>{x}</p>)}
          <div style={{ display: 'grid', gap: 12, marginTop: 10 }}>{d.shifts.filter(s => opened.shift_ids.includes(s.shift_id)).map(s => <MyShift key={s.shift_id} s={s} today={d.today} mates={d.with[s.shift_id]} allMates ask={askFor(d.asks, s.shift_id)} onDone={done} />)}</div>
          {opened.date >= d.today && !opened.shift_ids.length && opened.kind !== 'leave' && opened.kind !== 'asked' && <a href="/staff/portal/availability" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 48, color: T.deep, fontSize: 15, fontWeight: 600 }}>{opened.kind === 'cant' ? 'Change when I can’t work' : 'I can’t work this day'}</a>}
        </div>
      </Sheet>}
    </div>
  )
}

function Month({ month, d, days, onMonth, onOpen }: { month: string; d: MyRoster; days: Map<string, MyDay>; onMonth: (m: string) => void; onOpen: (date: string) => void }) {
  const first = monthOf(d.weeks[0].days[0].date), last = monthOf(d.weeks[d.weeks.length - 1].days[6].date), rows = d.weeks.filter(w => w.days.some(x => monthOf(x.date) === month))
  const turn = (n: number, t: string, mark: string) => { const to = stepMonth(month, n), ok = to >= first && to <= last; return <Btn kind="plain" aria-label={t} disabled={!ok} style={{ width: 52, padding: 0, fontSize: 20 }} onClick={() => onMonth(to)}>{mark}</Btn> }
  return (
    <section aria-label="Month" data-testid="my-month" data-month={month}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>{turn(-1, 'The month before', '‹')}<h2 style={{ fontSize: 18, fontWeight: 700, color: T.ink, margin: 0 }}>{dayWords(month + '-01', { month: 'long', year: 'numeric' })}</h2>{turn(1, 'The month after', '›')}</div>
      <div aria-hidden style={{ ...seven, fontSize: 14, color: T.muted, textAlign: 'center', marginBottom: 2 }}>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => <span key={x}>{x}</span>)}</div>
      {rows.map(w => <div key={w.monday} data-testid="my-week" data-week={w.monday} data-hours={w.out ? w.hours : 'not-out'} style={{ borderTop: '1px solid ' + T.line, paddingBottom: 6 }}>
        <div style={seven}>{w.days.map(x => <DayMark key={x.date} d={days.get(x.date)!} shifts={d.shifts} head={false} today={d.today} dim={monthOf(x.date) !== month} onOpen={onOpen} />)}</div>
        <p style={{ margin: '0 4px', fontSize: 14, color: T.muted, textAlign: 'right' }}>{weekName(w.monday, d.monday)}: <b style={{ color: T.ink }}>{w.out ? weekHours(w.hours) : 'not out yet'}</b></p>
      </div>)}
      {(monthOf(d.weeks[0].monday) === month || last === month) && <p style={{ fontSize: 14, color: T.muted, margin: '10px 4px 0', lineHeight: 1.45 }}>Four weeks back and four ahead are kept here.</p>}
    </section>
  )
}
