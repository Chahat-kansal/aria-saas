'use client'
/** NEW LOOK — the top of Home: what the shop took, day by day, against the days before. Every figure is from /api/pos/reports. */
import { useReader } from '@/lib/query/use-read'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { readDays, summarise, type Day } from './home-figures'

const RANGES = [[7, 'Week'], [30, 'Month']] as const
const money = (v: number) => '$' + (Number(v) || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const day = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + 'T12:00:00').toLocaleDateString('en-AU', o)

export default function NextHome({ heading, hasTill }: { heading: string; hasTill: boolean }) {
  const [range, setRange] = useState<number>(30), [rows, setRows] = useState<Day[] | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0)
  const read = useReader()
  useEffect(() => {
    let live = true; setRows(null); setFailed(false)
    readDays(range * 2, q => read(`/api/pos/reports?${q}`, { what: 'your sales', quiet: true }))
      .then(d => { if (!live) return; if (d) setRows(d); else setFailed(true) }).catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [range, tries, read])
  const s = rows ? summarise(rows, range) : null
  return (
    <section className="nx-home">
      <div className="nx-head"><h1>{heading}</h1>
        <div className="nx-seg" role="group" aria-label="Period">{RANGES.map(([n, l]) => <button key={n} type="button" aria-pressed={range === n} onClick={() => setRange(n)}>{l}</button>)}</div>
      </div>
      <div className="nx-card">
        {failed ? <div className="nx-none"><h2>Your sales could not be loaded</h2><p>Check the connection.</p><button type="button" className="nx-btn" onClick={() => setTries(t => t + 1)}>Try again</button></div>
          : !s ? <div className="nx-wait" role="status" aria-label="Loading your sales" />
          : s.count === 0 ? <div className="nx-none"><h2>No sales in the last {range} days</h2><p>Each sale at the till shows here, day by day.</p>{hasTill && <Link className="nx-btn nx-go" href="/pos/terminal">Open the till</Link>}</div>
          : <>
            <div className="nx-sum"><div><span>Sales in the last {range} days</span><strong>{money(s.total)}</strong></div>
              {s.change !== null && <p><b data-up={s.change >= 0 || undefined}>{Math.abs(s.change).toFixed(1)}% {s.change >= 0 ? 'more' : 'less'} than the {range} days before</b><span>{money(s.before)}</span></p>}
            </div>
            <Chart days={s.days} best={s.best} />
            <dl><div><dt>Sales</dt><dd>{s.count.toLocaleString('en-AU')}</dd></div><div><dt>Average sale</dt><dd>{money(s.total / s.count)}</dd></div><div><dt>Average day</dt><dd>{money(s.total / s.days.length)}</dd></div><div><dt>Best day</dt><dd>{money(s.days[s.best].revenue)}<small>{day(s.days[s.best].date, { weekday: 'long', day: 'numeric', month: 'long' })}</small></dd></div></dl>
          </>}
      </div>
    </section>
  )
}

function Chart({ days, best }: { days: Day[]; best: number }) {
  const box = useRef<HTMLDivElement>(null), [W, setW] = useState(900), [at, setAt] = useState(best)
  useEffect(() => { setAt(best) }, [best, days])
  useEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver(() => setW(Math.max(280, el.clientWidth))); ro.observe(el); return () => ro.disconnect() }, [])
  const H = W < 600 ? 200 : 250, L = 58, R = 16, B = 26, top = Math.max(...days.map(d => d.revenue), 1), step = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000].find(v => top / v <= 5) ?? top / 4, max = Math.ceil(top / step) * step
  const x = (i: number) => L + (W - L - R) * (days.length < 2 ? 0.5 : i / (days.length - 1)), y = (v: number) => 12 + (H - B - 12) * (1 - Math.max(0, v) / max)
  let line = `M${x(0)},${y(days[0].revenue)}`
  for (let i = 1; i < days.length; i++) { const m = (x(i - 1) + x(i)) / 2; line += `C${m},${y(days[i - 1].revenue)} ${m},${y(days[i].revenue)} ${x(i)},${y(days[i].revenue)}` }
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step), every = Math.max(1, Math.ceil(days.length / (W < 600 ? 3 : 7))), d = days[Math.min(at, days.length - 1)]
  const pick = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(days.length - 1, Math.round(((e.clientX - r.left - L) / (W - L - R)) * (days.length - 1))))) }
  return (
    <div className="nx-chart" ref={box}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} aria-label={`Sales by day. ${day(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${money(d.revenue)}`} onPointerMove={pick} onPointerDown={pick}
        onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setAt(a => Math.max(0, Math.min(days.length - 1, a + (e.key === 'ArrowLeft' ? -1 : 1)))) } }}>
        <defs><linearGradient id="nx-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--nx-lime)" stopOpacity=".2" /><stop offset="1" stopColor="var(--nx-lime)" stopOpacity="0" /></linearGradient></defs>
        {ticks.map(v => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="nx-line" /><text x={L - 10} y={y(v) + 4} textAnchor="end">{v ? '$' + v.toLocaleString('en-AU') : '0'}</text></g>)}
        {days.map((r, i) => (days.length - 1 - i) % every === 0 && <text key={r.date} x={x(i)} y={H - 6} textAnchor={i === days.length - 1 ? 'end' : 'middle'}>{day(r.date, { day: 'numeric', month: 'short' })}</text>)}
        <path d={`${line}L${x(days.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill="url(#nx-fill)" /><path d={line} fill="none" stroke="var(--nx-lime)" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx={x(Math.min(at, days.length - 1))} cy={y(d.revenue)} r="5.5" fill="var(--nx-card)" stroke="var(--nx-lime)" strokeWidth="2.5" />
      </svg>
      <div className="nx-tip" style={{ left: Math.max(120, Math.min(W - 120, x(Math.min(at, days.length - 1)))), top: y(d.revenue) - 12 }}><b>{money(d.revenue)}</b>, {d.count} {d.count === 1 ? 'sale' : 'sales'}, {day(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}</div>
    </div>
  )
}
