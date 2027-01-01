'use client'
/**
 * TEAM-8 — my roster, by week and by month: four weeks back and four ahead. Seven days across say work, leave, can't work or off by shape and word; a
 * tap on any day opens it. The week at the top has a card for each shift still to come, with its answers; the weeks after it are lists.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { askFor } from '@/lib/staff/my-asks'
import { weekHours, weekName, type MyDay, type MyWeek } from '@/lib/staff/my-days'
import type { MyRoster } from '@/lib/staff/my-roster'
import type { OwnShift } from '@/lib/staff/portal'
import { timedFetch } from '@/lib/staff/timed-fetch'
import { venueHm } from '@/lib/ui/venue-time'
import { CalendarCard } from '@/components/staff-app/CalendarCard'
import { MyShift } from '@/components/staff-app/MyShift'
import { Btn, DayStrip, Failed, fs, hm, LinkBtn, Note, Own, PageTop, Row, Rows, Sheet, Skeleton, T, type StripDay } from '@/components/staff-app/ui'
import { useWords } from '@/components/staff-app/words'

const monthOf = (ymd: string) => ymd.slice(0, 7), stepMonth = (m: string, n: number) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7)
type Words = ReturnType<typeof useWords>
const SAY = { work: 'work', leave: 'Leave', asked: 'off, leave asked for', cant: 'can’t work', off: 'Off', not_out: 'roster not out yet' } as const
const WORD = { work: 'Work', leave: 'Leave', asked: 'Asked', cant: 'Can\'t', off: 'Off', not_out: 'Not out' } as const
/** One day of mine for the strip: times on a work day, a word on every other. */
function asStrip({ w, day, known, times, shortTime }: Words, d: MyDay, shifts: OwnShift[], today: string, month?: string): StripDay {
  const on = shifts.filter(s => d.shift_ids.includes(s.shift_id)), one = on.find(s => !s.marked_off) ?? on[0], work = d.kind === 'work' && one
  const said = work ? w('work {times}', { times: on.map(s => times(s.start_time, s.end_time)).join(', ') }) : d.kind === 'cant' && d.also[0] ? known(d.also[0]) : w(SAY[d.kind])
  return {
    date: d.date, kind: d.kind === 'asked' || d.kind === 'not_out' ? 'off' : d.kind, open: d.kind === 'asked' || d.kind === 'not_out' ? d.kind : undefined, dim: !!month && monthOf(d.date) !== month,
    word: work ? shortTime(hm(one.start_time)) : w(WORD[d.kind]), sub: work ? (on.length > 1 ? `+${on.length - 1}` : shortTime(hm(one.end_time))) : undefined, say: `${day(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}${d.date === today ? `, ${w('Today')}` : ''}: ${said}`,
  }
}

export default function StaffSchedulePage() {
  const [d, setD] = useState<MyRoster | null>(null), [failed, setFailed] = useState(false), [kept, setKept] = useState(false), [view, setView] = useState<'week' | 'month'>('week'), [at, setAt] = useState(''), [month, setMonth] = useState(''), [open, setOpen] = useState<string | null>(null), words = useWords(), { w: t, day, known, times, clock } = words
  const load = useCallback(async () => {
    setFailed(false)
    const r = await timedFetch('/api/staff/portal/schedule?view=roster'), j = r.ok ? await r.json().catch(() => null) as MyRoster | null : null
    if (!j?.weeks) { setFailed(true); return }
    setD(j); setKept(r.headers.get('x-aria-kept') === '1'); setAt(a => a || j.monday); setMonth(m => m || monthOf(j.today))
  }, [])
  useEffect(() => { void load() }, [load])
  const close = useCallback(() => setOpen(null), []), done = () => { setOpen(null); void load() }
  const days = useMemo(() => new Map((d?.weeks ?? []).flatMap(w => w.days.map(x => [x.date, x] as const))), [d]), opened = open ? days.get(open) : undefined
  if (!d) return <div><PageTop title={t('My roster')} />{failed ? <Failed what={t('Your roster')} onTry={() => void load()} /> : <Skeleton blocks={[48, 150, 190]} />}</div>

  const strip = (w: MyWeek, m?: string) => <DayStrip days={w.days.map(x => asStrip(words, x, d.shifts, d.today, m))} today={d.today} onPick={setOpen} label={t('Week of {day}', { day: day(w.monday, { day: 'numeric', month: 'long' }) })} />
  const hours = (h: number) => { const m = /^(\d+)h (\d+)m$/.exec(weekHours(h)); return m ? t('{h}h {m}m', { h: m[1], m: m[2] }) : h === 1 ? t('1 hour') : t('{n} hours', { n: +h.toFixed(2) }) }
  const hoursOf = (w: MyWeek) => (w.out ? hours(w.hours) : t('not out yet')), stamp = (w: MyWeek) => ({ 'data-testid': 'roster-week', 'data-week': w.monday, 'data-hours': w.out ? w.hours : undefined })
  const i = Math.max(0, d.weeks.findIndex(w => w.monday === at)), months = [monthOf(d.weeks[0].days[0].date), monthOf(d.weeks[d.weeks.length - 1].days[6].date)]
  const step = (n: number) => (view === 'week' ? d.weeks[i + n]?.monday : (m => (m >= months[0] && m <= months[1] ? m : undefined))(stepMonth(month, n)))
  const go = (n: number) => { const to = step(n); if (to) (view === 'week' ? setAt : setMonth)(to) }
  return (
    <div>
      <PageTop title={t('My roster')} sub={t('Four weeks back and four ahead. Tap a day to see it.')} />
      {failed ? <div style={{ marginBottom: 14 }}><Failed what={t('Your roster')} onTry={() => void load()}><b data-testid="saved-at" data-at={d.now}>{t('Saved at {time}.', { time: clock(venueHm(d.now, d.timezone)) })}</b> {t('It may be out of date.')}</Failed></div>
        : kept && <div style={{ marginBottom: 14 }}><Note tone="warn"><b data-testid="saved-at" data-at={d.now}>{t('Saved at {time}.', { time: clock(venueHm(d.now, d.timezone)) })}</b> {t('No connection just now, so anything newer is not here.')}</Note></div>}
      <div role="group" aria-label={t('Week or month')} style={{ display: 'flex', gap: 8, marginBottom: 8 }}>{([['week', 'Week'], ['month', 'Month']] as const).map(([v, name]) => <Btn key={v} data-testid="roster-view" data-view={v} kind={view === v ? 'main' : 'plain'} aria-pressed={view === v} style={{ flex: 1 }} onClick={() => setView(v)}>{t(name)}</Btn>)}</div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 14 }}>
        <Btn data-testid="roster-earlier" kind="plain" aria-label={t(view === 'week' ? 'The week before' : 'The month before')} disabled={!step(-1)} style={{ width: 52, padding: 0, fontSize: fs(20) }} onClick={() => go(-1)}>‹</Btn>
        <h2 aria-live="polite" style={{ fontSize: fs(18), fontWeight: 700, color: T.ink, margin: 0, textAlign: 'center' }}>{view === 'week' ? known(weekName(d.weeks[i].monday, d.monday)) : day(month + '-01', { month: 'long', year: 'numeric' })}</h2>
        <Btn data-testid="roster-later" kind="plain" aria-label={t(view === 'week' ? 'The week after' : 'The month after')} disabled={!step(1)} style={{ width: 52, padding: 0, fontSize: fs(20) }} onClick={() => go(1)}>›</Btn>
      </div>
      {view === 'week' ? d.weeks.slice(i).map((w, n) => {
        const mine = d.shifts.filter(s => w.days.some(x => x.shift_ids.includes(s.shift_id))), coming = mine.filter(s => s.start_time.slice(0, 10) >= d.today), left = +coming.filter(s => !s.marked_off).reduce((sum, s) => sum + s.hours, 0).toFixed(2), past = w.monday < d.monday
        // The first week is the one being looked at. Everything after it is a list, or a page of 25 cards would hide next week.
        const cards = n === 0 && !past ? coming : [], lines = n === 0 && !past ? [] : mine
        return (
          <section key={w.monday} {...stamp(w)} style={{ marginBottom: 26 }}>
            {n > 0 && <h3 style={{ fontSize: fs(16), fontWeight: 700, color: T.ink, margin: 0 }}>{known(weekName(w.monday, d.monday))}</h3>}
            <p style={{ fontSize: fs(15), color: T.ink, margin: '2px 0 8px', lineHeight: 1.4 }}>{t('Week of {day}', { day: day(w.monday, { day: 'numeric', month: 'long' }) })}: <b>{hoursOf(w)}</b>{w.monday === d.monday && w.hours - left > .01 ? `, ${left > .01 ? t('{hours} still to come', { hours: hours(left) }) : t('none still to come')}` : ''}</p>
            {strip(w)}
            {w.out && !cards.length && !lines.length && <p style={{ fontSize: fs(15), color: T.muted, margin: '10px 0 0' }}>{t(mine.length ? 'No more shifts for you this week.' : 'No shifts for you in this week.')}</p>}
            {cards.length > 0 && <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>{cards.map(s => <MyShift key={s.shift_id} s={s} today={d.today} mates={d.with[s.shift_id]} ask={askFor(d.asks, s.shift_id)} onDone={() => void load()} />)}</div>}
            {lines.length > 0 && <div style={{ marginTop: 10 }}><Rows>{lines.map(s => { const no = s.marked_off ? t('Marked off') : s.declined_at ? t('Can\'t') : askFor(d.asks, s.shift_id) ? t('Asked') : null
              return <Row key={s.shift_id} onClick={() => setOpen(s.start_time.slice(0, 10))} title={day(s.start_time)} sub={<>{times(s.start_time, s.end_time)}{s.area_name && <>, <Own>{s.area_name}</Own></>}{s.moved_from && !past && <span style={{ display: 'block', color: T.amber, fontWeight: 600 }}>{t('This moved. It was {was}.', { was: `${day(s.moved_from.start)}, ${times(s.moved_from.start, s.moved_from.end)}` })}</span>}</>} right={no ? <b style={{ fontWeight: 600, color: T.amber }}>{no}</b> : past ? undefined : s.confirmed_by_staff ? <b style={{ fontWeight: 600, color: T.deep }}>✓ {t('Yes')}</b> : undefined} /> })}</Rows></div>}
          </section>
        )
      }) : <section aria-label={t('Month')} data-month={month}>
        {d.weeks.filter(w => w.days.some(x => monthOf(x.date) === month)).map(w => <div key={w.monday} {...stamp(w)} style={{ borderTop: '1px solid ' + T.line, padding: '4px 0 8px' }}>
          {strip(w, month)}
          <p style={{ margin: '4px 0 0', fontSize: fs(14.5), color: T.muted, textAlign: 'end' }}>{known(weekName(w.monday, d.monday))}: <b style={{ color: T.ink }}>{hoursOf(w)}</b></p>
        </div>)}
        <p style={{ fontSize: fs(14.5), color: T.muted, margin: '10px 0 0', lineHeight: 1.45 }}>{t('Four weeks back and four ahead are kept here.')}</p>
      </section>}
      <LinkBtn kind="soft" href="/staff/portal#open-shifts" style={{ width: '100%', marginTop: 4 }}>{t('Open shifts you can take')}</LinkBtn>
      <CalendarCard />
      {opened && <Sheet title={day(opened.date, { weekday: 'long', day: 'numeric', month: 'long' })} onClose={close}>
        <div data-testid="day-details" data-day={opened.date} data-is={opened.kind}>
          {!opened.shift_ids.length && <p style={{ fontSize: fs(16), lineHeight: 1.5, color: T.ink, margin: '4px 0 0' }}>{t(opened.kind === 'leave' ? 'You are on leave.' : opened.kind === 'asked' ? 'You asked for leave. Your manager has not answered yet.' : opened.kind === 'cant' ? 'You are not on.' : opened.kind === 'not_out' ? 'The roster for this week is not out yet.' : 'You are off.')}</p>}
          {opened.also.map(x => <p key={x} style={{ fontSize: fs(15), lineHeight: 1.5, color: T.muted, margin: '6px 0 0' }}>{known(x)}</p>)}
          <div style={{ display: 'grid', gap: 12, marginTop: 10 }}>{d.shifts.filter(s => opened.shift_ids.includes(s.shift_id)).map(s => <MyShift key={s.shift_id} s={s} today={d.today} mates={d.with[s.shift_id]} allMates ask={askFor(d.asks, s.shift_id)} onDone={done} />)}</div>
          {opened.date >= d.today && !opened.shift_ids.length && opened.kind !== 'leave' && opened.kind !== 'asked' && <LinkBtn kind="soft" href="/staff/portal/availability" style={{ width: '100%', marginTop: 14 }}>{t(opened.kind === 'cant' ? 'Change when I can’t work' : 'I can’t work this day')}</LinkBtn>}
        </div>
      </Sheet>}
    </div>
  )
}
