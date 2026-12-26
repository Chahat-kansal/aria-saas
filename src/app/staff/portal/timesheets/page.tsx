'use client'
/** TEAM-8 (bars 15 and 16) — a staff member's hours, week by week, from the same timecard their manager reads; and saying they are right, or that something is wrong. */
import { useState } from 'react'
import { ConfirmWeek, WrongHours } from '@/components/staff-app/ConfirmWeek'
import { HoursQuestions, type HoursQuestion } from '@/components/staff-app/HoursQuestions'
import { Btn, Card, Empty, Failed, fs, money, Note, Own, PageTop, Skeleton, T, Title, useLoad } from '@/components/staff-app/ui'
import { useWords } from '@/components/staff-app/words'
import { sayTimes } from '@/lib/staff/clock-words'
import type { Phrase } from '@/lib/staff/portal-words'
import type { MyDay, MyWeek } from '@/lib/staff/my-hours'
import type { CardLine } from '@/lib/staff/timesheet-card'

interface Data { timezone: string | null; questions: HoursQuestion[]; weeks: MyWeek[]; today: string }
/** One more than a month, so a whole monthly pay is always here. */
const WEEKS = 5
const TYPE: Record<string, Phrase> = { ordinary: 'Ordinary', evening: 'Evening', early_morning: 'Early morning', saturday: 'Saturday', sunday: 'Sunday', public_holiday: 'Public holiday', overtime: 'Overtime', minimum_shift: 'Minimum shift top-up', missed_meal: 'Missed meal break', leave: 'Leave' }
const row = { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: fs(15), color: T.ink, lineHeight: 1.5 } as const, quiet = { margin: '4px 0 0', fontSize: fs(14.5), color: T.muted, lineHeight: 1.45 } as const
const Line = ({ a, b }: { a: string; b: string }) => <p style={{ ...row, margin: '2px 0 0' }}><span style={{ color: T.muted }}>{a}</span><span style={{ textAlign: 'end', fontVariantNumeric: 'tabular-nums' }}>{b}</span></p>
function Pay({ l }: { l: CardLine }) { const { w } = useWords(); return <div data-testid="hours-line" data-type={l.type} data-hours={l.hours ?? 'unknown'} data-cents={l.pay_cents ?? 'unknown'}><Line a={`${TYPE[l.type] ? w(TYPE[l.type]) : l.type}${l.hours == null ? '' : ', ' + (l.pay_rate_cents == null ? w('{n} hours', { n: l.hours.toFixed(2) }) : w('{n} hours at {rate}', { n: l.hours.toFixed(2), rate: money(l.pay_rate_cents) }))}`} b={l.pay_cents == null ? (l.type === 'leave' ? w('See below') : w('Pay not known')) : money(l.pay_cents)} /></div> }

export default function StaffHoursPage() {
  const { w, day, known } = useWords(), { state, data: d, stale, reload } = useLoad<Data>(`/api/staff/portal/timesheets?weeks=${WEEKS}&cards=1`), [open, setOpen] = useState<string | null>(null), [wrong, setWrong] = useState<MyWeek | null>(null), [said, setSaid] = useState('')
  const full = (d?.weeks ?? []).filter(w => w.days.some(x => x.sheets.length || x.rostered.length || x.leave.length)), first = full[0]?.from
  return (
    <div>
      <PageTop title={w('My hours')} sub={w('Your last {n} weeks, the same as your manager sees them.', { n: WEEKS })} />
      {state === 'loading' && <Skeleton blocks={[120, 220]} />}
      {state === 'denied' && <Empty title={w('You are signed out')}>{w('Sign in again to see this page.')}</Empty>}
      {(state === 'failed' || stale) && <div style={{ marginBottom: 14 }}><Failed what={w('Your hours')} onTry={() => void reload()}>{d ? w('What is below may be out of date. Check your signal.') : undefined}</Failed></div>}
      {said && <Note tone="good">{said}</Note>}
      {d && <>
        <HoursQuestions questions={d.questions} tz={d.timezone} onAnswered={() => void reload()} />
        {!full.length && <Empty title={w('No hours in the last {n} weeks', { n: WEEKS })}>{w('They show here once you have a shift or clock in.')}</Empty>}
        {full.map(k => { const show = (open ?? first) === k.from; return (
          <section key={k.from} data-testid="hours-week" data-week={k.from} data-hours={k.total_hours} data-cents={k.pay_cents ?? 'unknown'} data-confirmed={k.confirmed}>
            <Title right={<span style={{ fontSize: fs(14.5), color: T.muted }}>{k.paid ? w('Paid') : k.state === 'approved' ? w('Approved') : k.finished ? (k.state === 'none' ? '' : w('Waiting for approval')) : w('This week')}</span>}>{w('{from} to {to}', { from: day(k.from), to: day(k.to) })}</Title>
            <Card>
              <div style={{ ...row, fontSize: fs(18), fontWeight: 700 }}><span>{w('{n} hours', { n: k.total_hours.toFixed(2) })}</span><span>{k.pay_cents == null ? (k.total_hours ? w('Pay not known') : '') : money(k.pay_cents)}</span></div>
              <p style={quiet}>{k.pay_cents == null && k.total_hours ? w('There is no pay rate on file for you. Ask your manager.') : w('Hours worked, before tax.')}{k.finished ? '' : ' ' + w('So far this week.')}</p>
              {show && <>
                {k.days.map(x => <Day key={x.day} d={x} today={d.today} />)}
                <div style={{ borderTop: '1px solid ' + T.line, marginTop: 14, paddingTop: 12 }}><p style={{ margin: '0 0 4px', fontSize: fs(15), fontWeight: 700, color: T.ink }}>{w('The week by pay type')}</p>{k.totals.length ? k.totals.map((l, i) => <Pay key={l.type + i} l={l} />) : <p style={quiet}>{w('Nothing to pay yet.')}</p>}</div>
                {k.history.length > 0 && <div data-testid="hours-changes" style={{ borderTop: '1px solid ' + T.line, marginTop: 14, paddingTop: 12 }}><p style={{ margin: '0 0 4px', fontSize: fs(15), fontWeight: 700, color: T.ink }}>{w('What was changed')}</p>{k.history.map((x, i) => <p key={i} style={{ ...quiet, color: T.ink }}>{day(x.day)}: <Own>{known(x.text)}</Own></p>)}</div>}
                {k.corrections.map((c, i) => <Note key={i} tone="warn">{day(c.day)}: <Own>{known(c.text)}</Own>{c.pay_cents != null ? ' ' + w(c.pay_cents < 0 ? 'Less pay: {amount}' : 'More pay: {amount}', { amount: money(Math.abs(c.pay_cents)) }) : ''}</Note>)}
              </>}
              {k.claims.map(c => <Note key={c.sheet_id + c.at} tone={c.state === 'waiting' ? 'warn' : 'good'}><span data-testid="hours-claim" data-state={c.state} data-day={c.day}>{day(c.day)}: <Own>{w('You said: “{text}”', { text: c.why })}</Own> {c.state === 'waiting' ? w('Your manager has not answered yet.') : c.state === 'kept' ? <Own>{w('The hours stayed as they were: “{text}”', { text: c.answer ?? '' })}</Own> : c.state === 'approved' ? w('The hours were approved as they are.') : w('The hours have been changed since. Look above.')}</span></Note>)}
              <Btn kind="soft" aria-expanded={show} style={{ width: '100%', marginTop: 14 }} onClick={() => setOpen(show ? 'none' : k.from)}>{show ? w('Hide the days') : w('Show each day')}</Btn>
              {k.finished && <ConfirmWeek week={k.from} confirmed={k.confirmed} ready={k.can_confirm || k.confirmed} why={k.days.some(x => x.sheets.some(s => !s.out)) ? w('One shift has no finish time, so you cannot say the week is right yet. Tell your manager the time under “Something is wrong”.') : undefined} onDone={() => { setSaid(w('Thank you. Your manager can see you agreed.')); void reload() }} onWrong={() => { setSaid(''); setWrong(k) }} />}
            </Card>
          </section>
        ) })}
      </>}
      {wrong && d && <WrongHours days={wrong.days.filter(x => x.day <= d.today)} onClose={() => setWrong(null)} onSent={() => { setWrong(null); setSaid(w('Sent to your manager. You will be told what they do.')); void reload() }} />}
    </div>
  )
}

function Day({ d, today }: { d: MyDay; today: string }) {
  const { w, day, known, clock, lang } = useWords()
  if (!d.sheets.length && !d.rostered.length && !d.leave.length) return null
  return (
    <div data-testid="hours-day" data-day={d.day} data-hours={d.total_hours} style={{ borderTop: '1px solid ' + T.line, marginTop: 12, paddingTop: 12 }}>
      <p style={{ ...row, margin: 0, fontWeight: 700 }}><span>{day(d.day)}</span><span>{d.sheets.length ? w('{n} hours', { n: d.total_hours.toFixed(2) }) : ''}</span></p>
      <Line a={w('Rostered')} b={d.rostered.length ? d.rostered.map(r => { const times = sayTimes(lang, r.start, r.end); return r.break_min ? w('{times}, {n} min break', { times, n: r.break_min }) : times }).join('; ') : w('Not rostered')} />
      {d.sheets.map(s => <div key={s.id} data-testid="hours-sheet" data-in={s.in} data-out={s.out ?? ''} data-break={s.break_min}><Line a={w('Clocked in')} b={clock(s.in)} /><Line a={w('Clocked out')} b={s.out ? clock(s.out) : (s.running ? w('Still working') : w('No finish time'))} /><Line a={w('Break')} b={s.break_min ? w('{n} min', { n: s.break_min }) : w('None')} /></div>)}
      {!d.sheets.length && d.rostered.length > 0 && !d.leave.length && <Line a={w('Clocked in')} b={d.day < today ? w('No record') : w('Not yet')} />}
      {d.lines.map((l, i) => <Pay key={l.type + i} l={l} />)}
      {d.lines.filter(l => l.type === 'leave').map((l, i) => <p key={i} style={quiet}>{known(l.reason)}</p>)}
    </div>
  )
}
