'use client'
/** TEAM-7 (bars 1 and 2) — the week's sales plan: forecast from the till, the manager's own figure over it, hours and wages against it, and what was sold. */
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { TargetNote } from '@/components/staff/SalesPlanDrawer'
import { btn, C, card, field, lab, para, send } from '@/components/staff/hr-ui'
import { addDaysYmd, formatAuDate } from '@/lib/date-au'
import { useRead } from '@/lib/query/use-read'
import { againstPlan, dollars, perHourWords, type PlanDay, type SalesPlan } from '@/lib/staff/sales-plan'
import { mondayOf, venueMonday } from '@/lib/staff/schedule-week'

const CSS = `.sp-r{display:grid;grid-template-columns:minmax(118px,1.3fr) repeat(var(--n),minmax(78px,1fr));gap:0 10px;align-items:center;padding:9px 12px;border-top:1px solid ${C.line};font-variant-numeric:tabular-nums}
.sp-r>*{text-align:right}.sp-r>:first-child{text-align:left}.sp-h{color:${C.muted};font-size:14px;border-top:none}.sp-l{display:none}.sp-s{display:block;font-size:13.5px;color:${C.muted}}
@media (max-width:900px){.sp-h{display:none}.sp-r{grid-template-columns:1fr 1fr;gap:10px 14px;padding:14px 12px}.sp-r>*{text-align:left}.sp-r>:first-child{grid-column:1/-1;font-size:16px}.sp-l{display:block;font-size:13.5px;color:${C.muted}}}`
const amber = 'var(--team-warn, #D9822B)'

export default function SalesPlanPage() {
  const { business } = useBusinessContext(), tz = (business as unknown as { timezone?: string } | null)?.timezone ?? null
  const [week, setWeek] = useState<string | null>(null), [site, setSite] = useState<string | null>(null), [typed, setTyped] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [said, setSaid] = useState('')
  useEffect(() => { const q = new URLSearchParams(window.location.search).get('week') ?? ''; setWeek(/^\d{4}-\d{2}-\d{2}$/.test(q) && !isNaN(Date.parse(q)) ? mondayOf(q) : business ? venueMonday(tz) : null) }, [business, tz])
  const { data, error, reload } = useRead<SalesPlan>(week ? `/api/staff/sales-plan?week=${week}${site ? `&outlet_id=${site}` : ''}` : null, { what: 'the sales plan' })
  const plan = data && data.week === week ? data : null
  const go = (w: string) => { if (Object.keys(typed).length && !confirm('You have typed figures that are not saved. Leave them?')) return; setTyped({}); setSaid(''); window.history.replaceState(null, '', '?week=' + w); setWeek(w) }
  // What is different from what is stored. A figure that is not a number holds the save back rather than being dropped.
  const changes = useMemo(() => Object.entries(typed).flatMap(([date, v]) => { const d = plan?.days.find(x => x.date === date), t = v.replace(/[$,\s]/g, ''), n = t === '' ? null : Number(t); return !d || n === d.typed ? [] : [{ date, amount: n }] }), [typed, plan])
  const wrong = changes.some(c => c.amount !== null && !(c.amount >= 0 && c.amount <= 9_999_999))
  const save = async () => {
    setBusy(true); const r = await send('/api/staff/sales-plan', 'POST', { week, outlet_id: site, days: changes }); setBusy(false)
    if (!r) return
    setTyped({}); setSaid(Array.isArray(r.not_saved) ? 'Some days were not saved.' : 'Saved.'); await reload()
  }
  const year = !!plan?.days.some(d => d.year_before !== null)   // a shop with no sales a year ago has nothing to put in that column
  const cols = plan?.money === false ? ['Hours needed', 'Hours rostered'] : [...(year ? ['A year before'] : []), 'A week before', 'Forecast', 'Your figure', 'Sold', 'Hours needed', 'Hours rostered', 'Wage target', 'Wages rostered']
  return (
    <div data-testid={plan ? 'sales-plan' : undefined} data-week={plan ? week : undefined} style={{ padding: '14px 16px 40px', maxWidth: 1240, color: C.text, fontFamily: 'Inter, sans-serif' }}>
      <style>{CSS}</style>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 10 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0, flex: '1 1 220px' }}>Sales plan</h1>
        {plan && plan.sites.length > 1 && <select aria-label="Site" value={site ?? plan.outlet_id ?? ''} onChange={e => { setTyped({}); setSite(e.target.value) }} style={{ ...field, width: 'auto', marginTop: 0 }}>{plan.sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
        {week && <><button type="button" style={btn()} onClick={() => go(addDaysYmd(week, -7))}>← Week before</button><b style={{ fontSize: 15 }}>{formatAuDate(week)} to {formatAuDate(addDaysYmd(week, 6))}</b><button type="button" style={btn()} onClick={() => go(addDaysYmd(week, 7))}>Week after →</button>
          <Link href={`/dashboard/staff/roster?week=${week}`} style={{ ...btn(), display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>Roster for this week</Link></>}
      </div>
      {error && !plan && <p role="alert" style={{ ...card, fontSize: 15 }}>The sales plan could not be loaded. <button type="button" style={{ ...btn(), marginLeft: 8 }} onClick={() => void reload()}>Try again</button></p>}
      {!error && !plan && <div aria-busy="true" aria-label="Working out the plan" style={{ height: 380, borderRadius: 14, background: C.card }} />}
      {plan && <>
        <div style={{ ...card, padding: 0, overflow: 'hidden', ['--n' as string]: cols.length }}>
          <div className="sp-r sp-h" aria-hidden><span>Day</span>{cols.map(c => <span key={c}>{c}</span>)}</div>
          {plan.days.map(d => <Day key={d.date} d={d} year={year} money={plan.money} mayChange={plan.may_change} value={typed[d.date] ?? (d.typed === null ? '' : String(d.typed))} type={v => { setSaid(''); setTyped(t => ({ ...t, [d.date]: v })) }} />)}
        </div>
        {plan.may_change && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', marginBottom: 8 }}>
          <button type="button" data-testid="plan-save" disabled={busy || !changes.length || wrong} style={{ ...btn(true), opacity: changes.length && !wrong ? 1 : 0.55 }} onClick={() => void save()}>{busy ? 'Saving' : 'Save my figures'}</button>
          <span role="status" style={{ fontSize: 14.5, color: wrong ? amber : C.muted }}>{wrong ? 'One of those is not an amount in dollars.' : changes.length ? `${changes.length} ${changes.length === 1 ? 'day' : 'days'} not saved yet` : said}</span>
        </div>}
        {plan.money ? <>
          <p style={para}>The forecast is what this shop usually takes on that weekday: the average of the 4 weeks before, public holidays left out. Fewer than 2 such days on record and it says unknown. Type over any day; clear your figure to go back.</p>
          <TargetNote plan={plan} />
          {plan.owner && <Setting key={String(plan.target_pct)} label="Wages, % of sales to aim for" now={plan.target_pct} save={v => send('/api/staff/roster/check', 'PUT', { labour_target_pct: v === '' ? null : v })} done={reload} />}
        </> : <p style={para}>The owner has not let you see dollar figures, so this shows hours only.</p>}
        <p style={para}>Hours needed follow your opening hours, cover rules and usual sales by hour, and move with a figure you type, here, on the roster and when Aria builds the week.</p>
        {plan.per_hour && <p style={para} data-testid="plan-per-hour" data-from={plan.per_hour.from}>{perHourWords(plan.per_hour, plan.target_pct)}</p>}
        {plan.owner && plan.per_hour && <Setting key={plan.per_hour.from + plan.per_hour.dollars} label="Sales for each hour of work, $" now={plan.per_hour.from === 'own' ? plan.per_hour.dollars : null} save={v => send('/api/staff/sales-plan', 'PUT', { sales_per_hour: v === '' ? null : Number(v) })} done={reload} />}
      </>}
    </div>
  )
}

function Day({ d, year, money, mayChange, value, type }: { d: PlanDay; year: boolean; money: boolean; mayChange: boolean; value: string; type: (v: string) => void }) {
  const gap = againstPlan(d.actual, d.forecast), over = d.cost_cents !== null && d.target_cents !== null && d.cost_cents > d.target_cents, short = d.hours_needed !== null && d.hours_rostered < d.hours_needed - 0.05
  const name = new Date(d.date + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }), L = ({ children }: { children: string }) => <span className="sp-l">{children}</span>, sold = (n: number | null) => (n === null ? <span style={{ color: C.muted }}>none on record</span> : dollars(n))
  return (
    <div className="sp-r" data-testid="plan-day" data-day={d.date} style={{ fontSize: 15 }}>
      <span style={{ fontWeight: 600 }}>{name}{d.holiday && <span className="sp-s" style={{ color: amber }}>{d.holiday}</span>}</span>
      {money && <>
        {year && <span><L>A year before</L>{sold(d.year_before)}</span>}
        <span><L>A week before</L>{sold(d.week_before)}</span>
        <span data-testid="plan-forecast" data-value={d.forecast ?? 'unknown'} data-source={d.source ?? 'none'}><L>Forecast</L><b>{d.forecast === null ? 'unknown' : dollars(d.forecast)}</b><span className="sp-s">{d.source === 'typed' ? (d.till === null ? 'you typed it' : `you typed it, till says ${dollars(d.till)}`) : d.source === 'till' ? (d.holiday ? 'a usual day, not a holiday' : 'from the till') : 'too few sales on record'}</span></span>
        <label><L>Your figure</L><input data-testid="plan-forecast-input" aria-label={`Your sales figure for ${name}, dollars`} inputMode="decimal" disabled={!mayChange} value={value} placeholder="$" onChange={e => type(e.target.value)} style={{ ...field, marginTop: 0, minHeight: 44, textAlign: 'right', padding: '6px 8px' }} /></label>
        <span {...(d.past ? { 'data-testid': 'plan-actual', 'data-value': d.actual ?? 'unknown' } : {})}><L>Sold</L>{!d.past ? <span style={{ color: C.muted }}>not yet</span> : d.actual === null ? 'unknown' : dollars(d.actual)}{gap && <span className="sp-s">{gap.diff === 0 ? 'as planned' : `${dollars(Math.abs(gap.diff))} ${gap.diff > 0 ? 'over' : 'under'}${gap.pct === null ? '' : `, ${Math.abs(gap.pct)}%`}`}</span>}</span>
      </>}
      <span data-testid="plan-hours-needed" data-value={d.hours_needed ?? 'unknown'}><L>Hours needed</L>{d.hours_needed?.toFixed(1) ?? <span style={{ color: C.muted }}>{d.needed_note}</span>}</span>
      <span data-testid="plan-hours-rostered" data-value={d.hours_rostered}><L>Hours rostered</L>{d.hours_rostered.toFixed(1)}{short && <span className="sp-s" style={{ color: amber }}>{(d.hours_needed! - d.hours_rostered).toFixed(1)} short</span>}</span>
      {money && <>
        <span data-testid="plan-wage-target" data-value={d.target_cents === null ? 'unknown' : (d.target_cents / 100).toFixed(2)}><L>Wage target</L>{d.target_cents === null ? 'unknown' : dollars(d.target_cents / 100)}</span>
        <span data-testid="plan-cost-rostered" data-value={d.cost_cents === null ? 'unknown' : (d.cost_cents / 100).toFixed(2)}><L>Wages rostered</L>{d.cost_cents === null ? 'unknown' : dollars(d.cost_cents / 100)}{over && <span className="sp-s" style={{ color: amber }}>{dollars((d.cost_cents! - d.target_cents!) / 100)} over</span>}</span>
      </>}
    </div>
  )
}

/** One number the owner may set. Empty takes it away. */
function Setting({ label, now, save, done }: { label: string; now: number | null; save: (v: string) => Promise<unknown>; done: () => Promise<void> }) {
  const was = now === null ? '' : String(now), [v, setV] = useState(was), [busy, setBusy] = useState(false), t = v.replace(/[$%,\s]/g, '')
  return <div style={{ display: 'flex', gap: 8, alignItems: 'end', margin: '6px 0 12px' }}><label style={{ ...lab, marginTop: 0 }}>{label}<input inputMode="decimal" value={v} onChange={e => setV(e.target.value)} style={{ ...field, width: 150, display: 'block' }} /></label><button type="button" disabled={busy || t === was || (t !== '' && !(Number(t) >= 1))} style={btn()} onClick={() => { setBusy(true); void save(t).then(async ok => { if (ok) await done(); setBusy(false) }) }}>Set it</button></div>
}
