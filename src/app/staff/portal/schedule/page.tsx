'use client'
import { useCallback, useEffect, useState } from 'react'
import type { OwnShift } from '@/lib/staff/portal'
import { MyShift } from '@/components/staff-app/MyShift'
import { Btn, Card, dayWords, hoursWords, Note, PageTop, T } from '@/components/staff-app/ui'

/** "38 hours", "1 hour"; part hours as "7h 30m". */
const fullHours = (h: number) => Number.isInteger(+h.toFixed(2)) ? `${+h.toFixed(2)} hour${+h.toFixed(2) === 1 ? '' : 's'}` : hoursWords(h)

// TEAM-1 — every published shift for the next four weeks, each with its own answer.
export default function StaffSchedulePage() {
  const [shifts, setShifts] = useState<OwnShift[]>([]), [today, setToday] = useState(''), [state, setState] = useState<'loading' | 'ok' | 'failed'>('loading')
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/staff/portal/schedule')
      if (!r.ok) throw new Error()
      const j = await r.json() as { shifts?: OwnShift[]; today?: string }
      setShifts(j.shifts ?? []); setToday(j.today ?? ''); setState('ok')
    } catch { setState('failed') }
  }, [])
  useEffect(() => { void load() }, [load])
  const coming = shifts.filter(s => s.start_time.slice(0, 10) >= today), weeks = [...new Set(shifts.map(s => s.week_start))].sort()   // this week stays, with its total, after its last shift
  return (
    <div>
      <PageTop title="My shifts" sub="The next four weeks. If you can't make one, say so here." />
      {state === 'loading' && <div aria-busy="true" className="animate-pulse">{[1, 2, 3].map(i => <div key={i} style={{ height: 150, borderRadius: 18, background: 'rgba(45,82,64,.08)', marginBottom: 14 }} />)}</div>}
      {state === 'failed' && <Card><Note>Your shifts could not be loaded. Check your signal.</Note><Btn style={{ width: '100%', marginTop: 12 }} onClick={() => { setState('loading'); void load() }}>Try again</Btn></Card>}
      {state === 'ok' && !shifts.length && <Card><p style={{ margin: 0, fontSize: 15.5, color: T.ink }}>No shifts published yet.</p><p style={{ margin: '4px 0 0', fontSize: 14.5, color: T.muted, lineHeight: 1.45 }}>They show here as soon as your manager publishes the roster.</p></Card>}
      {weeks.map(w => {
        const list = coming.filter(s => s.week_start === w), hoursIn = (xs: OwnShift[]) => xs.reduce((t, s) => t + s.hours, 0)
        // TEAM-7 — the whole week first, then what is left of it. It said only what was left, as if that were the week.
        const all = hoursIn(shifts.filter(s => s.week_start === w)), left = hoursIn(list)
        return (
          <section key={w} style={{ marginBottom: 26 }}>
            <h2 style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 15, fontWeight: 600, color: T.ink, margin: '0 4px 10px' }}><span>Week of {dayWords(w, { day: 'numeric', month: 'long' })}</span><span style={{ fontWeight: 400, color: T.muted }}>{fullHours(all)} this week{all - left > 0.01 ? `, ${left > 0.01 ? fullHours(left) : 'none'} still to come` : ''}</span></h2>
            {!list.length && <Card><Note tone="good">No more shifts for you this week.</Note></Card>}
            <div style={{ display: 'grid', gap: 12 }}>{list.map(s => <MyShift key={s.shift_id} s={s} today={today} onDone={() => void load()} />)}</div>
          </section>
        )
      })}
    </div>
  )
}
