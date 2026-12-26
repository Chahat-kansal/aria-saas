'use client'
/** TEAM-8 (bars 15 and 16) — a staff member's hours, week by week, from the same timecard their manager reads; and saying they are right, or that something is wrong. */
import { useState } from 'react'
import { ConfirmWeek, WrongHours } from '@/components/staff-app/ConfirmWeek'
import { HoursQuestions, type HoursQuestion } from '@/components/staff-app/HoursQuestions'
import { Btn, Card, dayWords, Empty, Failed, fs, money, Note, PageTop, Skeleton, T, Title, useLoad } from '@/components/staff-app/ui'
import type { MyDay, MyWeek } from '@/lib/staff/my-hours'
import { LINE_WORDS, type CardLine } from '@/lib/staff/timesheet-card'

interface Data { timezone: string | null; questions: HoursQuestion[]; weeks: MyWeek[]; today: string }
const h2 = (h: number | null) => (h == null ? 'not known' : `${h.toFixed(2)} h`), row = { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: fs(15), color: T.ink, lineHeight: 1.5 } as const, quiet = { margin: '4px 0 0', fontSize: fs(14.5), color: T.muted, lineHeight: 1.45 } as const
const Line = ({ a, b }: { a: string; b: string }) => <p style={{ ...row, margin: '2px 0 0' }}><span style={{ color: T.muted }}>{a}</span><span style={{ textAlign: 'end', fontVariantNumeric: 'tabular-nums' }}>{b}</span></p>
const Pay = ({ l }: { l: CardLine }) => <div data-testid="hours-line" data-type={l.type} data-hours={l.hours ?? 'unknown'} data-cents={l.pay_cents ?? 'unknown'}><Line a={`${LINE_WORDS[l.type] ?? l.type}${l.hours != null ? `, ${h2(l.hours)}` : ''}${l.pay_rate_cents != null ? ` at ${money(l.pay_rate_cents)}` : ''}`} b={l.pay_cents == null ? (l.type === 'leave' ? 'see below' : 'pay not known') : money(l.pay_cents)} /></div>

export default function StaffHoursPage() {
  const { state, data: d, stale, reload } = useLoad<Data>('/api/staff/portal/timesheets?weeks=4&cards=1'), [open, setOpen] = useState<string | null>(null), [wrong, setWrong] = useState<MyWeek | null>(null), [said, setSaid] = useState('')
  const full = (d?.weeks ?? []).filter(w => w.days.some(x => x.sheets.length || x.rostered.length || x.leave.length)), first = full[0]?.from
  return (
    <div>
      <PageTop title="My hours" sub="Your last 4 weeks, the same as your manager sees them." />
      {state === 'loading' && <Skeleton blocks={[120, 220]} />}
      {state === 'denied' && <Empty title="You are signed out">Sign in again to see your hours.</Empty>}
      {(state === 'failed' || stale) && <div style={{ marginBottom: 14 }}><Failed what="Your hours" onTry={() => void reload()}>{d ? 'What is below may be out of date. Check your signal.' : undefined}</Failed></div>}
      {said && <Note tone="good">{said}</Note>}
      {d && <>
        <HoursQuestions questions={d.questions} tz={d.timezone} onAnswered={() => void reload()} />
        {!full.length && <Empty title="No hours in the last 4 weeks">They show here once you have a shift or clock in.</Empty>}
        {full.map(w => { const show = (open ?? first) === w.from; return (
          <section key={w.from} data-testid="hours-week" data-week={w.from} data-hours={w.total_hours} data-cents={w.pay_cents ?? 'unknown'} data-confirmed={w.confirmed}>
            <Title right={<span style={{ fontSize: fs(14.5), color: T.muted }}>{w.paid ? 'Paid' : w.state === 'approved' ? 'Approved' : w.finished ? (w.state === 'none' ? '' : 'Waiting for approval') : 'This week'}</span>}>{dayWords(w.from)} to {dayWords(w.to)}</Title>
            <Card>
              <div style={{ ...row, fontSize: fs(18), fontWeight: 700 }}><span>{h2(w.total_hours)}</span><span>{w.pay_cents == null ? (w.total_hours ? 'Pay not known' : '') : money(w.pay_cents)}</span></div>
              <p style={quiet}>{w.pay_cents == null && w.total_hours ? 'There is no pay rate on file for you. Ask your manager.' : 'Hours worked, before tax.'}{w.finished ? '' : ' So far this week.'}</p>
              {show && <>
                {w.days.map(x => <Day key={x.day} d={x} today={d.today} />)}
                <div style={{ borderTop: '1px solid ' + T.line, marginTop: 14, paddingTop: 12 }}><p style={{ margin: '0 0 4px', fontSize: fs(15), fontWeight: 700, color: T.ink }}>The week by pay type</p>{w.totals.length ? w.totals.map((l, i) => <Pay key={l.type + i} l={l} />) : <p style={quiet}>Nothing to pay yet.</p>}</div>
                {w.history.length > 0 && <div data-testid="hours-changes" style={{ borderTop: '1px solid ' + T.line, marginTop: 14, paddingTop: 12 }}><p style={{ margin: '0 0 4px', fontSize: fs(15), fontWeight: 700, color: T.ink }}>What was changed</p>{w.history.map((x, i) => <p key={i} style={{ ...quiet, color: T.ink }}>{dayWords(x.day)}: {x.text}</p>)}</div>}
                {w.corrections.map((c, i) => <Note key={i} tone="warn">{dayWords(c.day)}: {c.text}{c.pay_cents != null ? ` ${c.pay_cents < 0 ? 'Less' : 'More'} pay: ${money(Math.abs(c.pay_cents))}.` : ''}</Note>)}
              </>}
              {w.claims.map(c => <Note key={c.sheet_id + c.at} tone={c.state === 'waiting' ? 'warn' : 'good'}><span data-testid="hours-claim" data-state={c.state} data-day={c.day}>{dayWords(c.day)}: you said “{c.why}” {c.state === 'waiting' ? 'Your manager has not answered yet.' : c.state === 'kept' ? `${c.by_name ?? 'The owner'} kept the hours: “${c.answer}”` : c.state === 'approved' ? 'The hours were approved as they are.' : 'The hours have been changed since. Look above.'}</span></Note>)}
              <Btn kind="soft" aria-expanded={show} style={{ width: '100%', marginTop: 14 }} onClick={() => setOpen(show ? 'none' : w.from)}>{show ? 'Hide the days' : 'Show each day'}</Btn>
              {w.finished && <ConfirmWeek week={w.from} confirmed={w.confirmed} ready={w.can_confirm || w.confirmed} why={w.days.some(x => x.sheets.some(s => !s.out)) ? 'One shift has no finish time, so you cannot say the week is right yet. Tell your manager the time under “Something is wrong”.' : undefined} onDone={() => { setSaid('Thank you. Your manager can see you agreed.'); void reload() }} onWrong={() => { setSaid(''); setWrong(w) }} />}
            </Card>
          </section>
        ) })}
      </>}
      {wrong && d && <WrongHours days={wrong.days.filter(x => x.day <= d.today)} onClose={() => setWrong(null)} onSent={() => { setWrong(null); setSaid('Sent to your manager. You will be told what they do.'); void reload() }} />}
    </div>
  )
}

function Day({ d, today }: { d: MyDay; today: string }) {
  if (!d.sheets.length && !d.rostered.length && !d.leave.length) return null
  return (
    <div data-testid="hours-day" data-day={d.day} data-hours={d.total_hours} style={{ borderTop: '1px solid ' + T.line, marginTop: 12, paddingTop: 12 }}>
      <p style={{ ...row, margin: 0, fontWeight: 700 }}><span>{dayWords(d.day)}</span><span>{d.sheets.length ? h2(d.total_hours) : ''}</span></p>
      <Line a="Rostered" b={d.rostered.length ? d.rostered.map(r => `${r.start} to ${r.end}${r.break_min ? `, ${r.break_min} min break` : ''}`).join('; ') : 'Not rostered'} />
      {d.sheets.map(s => <div key={s.id} data-testid="hours-sheet" data-in={s.in} data-out={s.out ?? ''} data-break={s.break_min}><Line a="Clocked in" b={s.in} /><Line a="Clocked out" b={s.out ?? (s.running ? 'Still working' : 'No finish time')} /><Line a="Break" b={s.break_min ? `${s.break_min} min` : 'None'} /></div>)}
      {!d.sheets.length && d.rostered.length > 0 && !d.leave.length && <Line a="Clocked in" b={d.day < today ? 'No record' : 'Not yet'} />}
      {d.lines.map((l, i) => <Pay key={l.type + i} l={l} />)}
      {d.lines.filter(l => l.type === 'leave').map((l, i) => <p key={i} style={quiet}>{l.reason}</p>)}
    </div>
  )
}
