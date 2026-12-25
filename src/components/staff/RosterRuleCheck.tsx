'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
/**
 * TEAM-3 — under the cost card on the roster: what is wrong with this week before it is published, one sentence each, and
 * where wages sit against the owner's target. It rechecks as the roster is edited. It never blocks publishing.
 */
import { useEffect, useRef, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import type { DayLineData } from '@/lib/staff/dayline-load'
import { meanwhile, quickBreaches } from '@/lib/staff/quick-check'
import { targetLine, type CheckShift } from '@/lib/staff/roster-check'
import type { planWeek } from '@/lib/staff/sales-plan'

export interface RuleBreach { kind: string; level: 'breach' | 'check'; staff_member_id: string | null; shift_id: string | null; date: string; text: string }
interface Data { breaches: RuleBreach[]; budget?: { cents: number; cost_cents: number; missing: number } | null; target: { pct: number | null; text: string; over: boolean | null } | null; target_pct: number | null; /** This roster's wages, for whoever may see them. */ cost?: { cents: number; missing: number } | null; pay_notes: string[]; rules: { confirmed: boolean; names: string; read_on: string; sources: Array<{ name: string; url: string; current_to: string }> } }
const C = { card: 'var(--bg-surface)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.08))' }

export default function RosterRuleCheck({ weekStart, shifts, outletId, onChecked, listed, line, plan }: { /** TEAM-7 — the week on the sales plan. Its forecast and target are the ones this card speaks of; null = not read yet, or no plan. */ plan?: ReturnType<typeof planWeek> | null; /** TEAM-7 — what the page knows about the team, to say the plain things at once. */ line?: DayLineData | null; outletId?: string | null; weekStart: string; shifts: unknown[]; onChecked?: (breaches: RuleBreach[], targetPct: number | null) => void; /** TEAM-7 — the sentences are listed above this card already, each with its button. */ listed?: boolean }) {
  const [d, setD] = useState<Data | null>(null), [failed, setFailed] = useState(false), [target, setTarget] = useState(''), [more, setMore] = useState(false), [tick, setTick] = useState(0)
  const cb = useRef(onChecked); cb.current = onChecked
  const last = useRef<{ week: string; body: string; breaches: RuleBreach[]; pct: number | null }>({ week: '', body: '', breaches: [], pct: null })
  const body = JSON.stringify({ week_start: weekStart, shifts, outlet_id: outletId ?? null })
  // M23 — rules, hours, leave and pay rates all feed this, so it is checked again whenever something is saved.
  const read = useReader()
  useOnDataChanged(() => setTick(x => x + 1))
  // TEAM-7 — the server's answer took 0.8 to 1.8 seconds on a busy shop. A short night or leave is known here already, so it is said at once;
  // the answer below takes its place. Never over an answer the server has already given for this very roster.
  useEffect(() => {
    if (!line || line.week !== weekStart || last.current.body === body) return
    const l = last.current.week === weekStart ? last.current : { breaches: [], pct: null }, now = JSON.parse(body).shifts as CheckShift[]
    cb.current?.(meanwhile<RuleBreach>(quickBreaches(now, line), l.breaches, now), l.pct)
  }, [body, line, weekStart])
  useEffect(() => {
    let live = true
    const t = setTimeout(async () => {
      try {
        const j = await read<Data>('/api/staff/roster/check', { body: JSON.parse(body), quiet: true })
        if (live) { const found = j.breaches.filter(b => b.kind !== 'not_checked'); last.current = { week: weekStart, body, breaches: found, pct: j.target_pct }; setD(j); setFailed(false); cb.current?.(found, j.target_pct) }
      } catch { if (live) setFailed(true) }
    }, 120)   // TEAM-7 — was 700. The alert has to be on the chip within a second of the edit; a newer edit still cancels an older check.
    return () => { live = false; clearTimeout(t) }
  }, [body, tick, read, weekStart])
  const saveTarget = async () => {
    const r = await saveFetch('/api/staff/roster/check', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ labour_target_pct: target.trim() === '' ? null : target }) })
    if (r.ok) setTarget('')
  }
  if (failed) return <p style={{ fontSize: 14, color: C.muted }}>The award check could not run. Publishing still works; check breaks and rest yourself.</p>
  if (!d) return <div aria-busy="true" style={{ height: 56, borderRadius: 12, background: C.card }} />
  const sits = d.target && plan && plan.forecast !== null && d.cost ? targetLine(plan.target_pct, d.cost.cents || (d.cost.missing ? null : 0), plan.forecast, d.cost.missing) : d.target
  const real = d.breaches.filter(b => b.kind !== 'not_checked'), notes = d.breaches.filter(b => b.kind === 'not_checked')
  return (
    <section aria-label="Award and fatigue check" style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: 14, color: C.text }}>
      <b style={{ fontSize: 15 }}>{real.length ? `${real.length} ${real.length === 1 ? 'thing' : 'things'} to look at before you publish` : 'Nothing breaks the award rules Aria can check'}</b>
      {!listed && real.map((b, i) => <p key={i} style={{ fontSize: 14.5, lineHeight: 1.5, margin: '8px 0 0', paddingLeft: 10, borderLeft: `3px solid ${b.level === 'breach' ? 'var(--team-warn, #D9822B)' : 'var(--team-line, rgba(127,127,127,.5))'}` }}>{b.text}</p>)}
      {d.budget && <p style={{ fontSize: 14.5, lineHeight: 1.5, margin: '12px 0 0', color: d.budget.cost_cents > d.budget.cents ? 'var(--team-warn, #D9822B)' : C.text }}>{d.budget.cost_cents > d.budget.cents ? `$${((d.budget.cost_cents - d.budget.cents) / 100).toFixed(2)} over this site’s weekly budget of $${(d.budget.cents / 100).toFixed(2)}.` : `$${((d.budget.cents - d.budget.cost_cents) / 100).toFixed(2)} left of this site’s weekly budget of $${(d.budget.cents / 100).toFixed(2)}.`}{d.budget.missing ? ` ${d.budget.missing} ${d.budget.missing === 1 ? 'shift has' : 'shifts have'} no pay rate, so it may cost more.` : ''}</p>}
      {sits && <p style={{ fontSize: 14.5, lineHeight: 1.5, margin: '12px 0 0', color: sits.over ? 'var(--team-warn, #D9822B)' : C.text }}>{sits.text}</p>}
      {d.target && <div style={{ display: 'flex', gap: 8, alignItems: 'end', marginTop: 8, flexWrap: 'wrap' }}>
        <label style={{ fontSize: 14, color: C.muted }}>Wage target, % of sales<input inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} placeholder={d.target_pct != null ? String(d.target_pct) : 'not set'} style={{ display: 'block', width: 130, minHeight: 44, marginTop: 4, borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', background: 'var(--bg-elevated)', color: C.text, padding: '6px 10px', fontSize: 16, fontFamily: 'inherit' }} /></label>
        <button type="button" onClick={() => void saveTarget()} disabled={target.trim() === '' && d.target_pct == null} style={{ minHeight: 44, borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', background: 'transparent', color: C.text, fontSize: 14.5, fontFamily: 'inherit', padding: '0 14px', cursor: 'pointer' }}>{target.trim() === '' && d.target_pct != null ? 'Clear target' : 'Save target'}</button>
      </div>}
      <button type="button" aria-expanded={more} onClick={() => setMore(v => !v)} style={{ minHeight: 44, background: 'none', border: 'none', color: 'var(--text-primary, #E8EDE7)', fontSize: 14.5, fontFamily: 'inherit', cursor: 'pointer', padding: 0, textDecoration: 'underline', marginTop: 6 }}>{more ? 'Hide what this checks' : 'What this checks, and what it does not'}</button>
      {more && <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.5 }}>
        <p style={{ margin: '4px 0' }}>Checked: rest between shifts, shortest shift, daily hours, meal breaks, the 38-hour week, leave, lapsed certificates and notice of changes to a published week. Read from {d.rules.sources.map((s, i) => <span key={s.url}>{i ? ', ' : ''}<a href={s.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>{s.name}</a> (current to {s.current_to})</span>)} on {d.rules.read_on}.</p>
        <p style={{ margin: '4px 0' }}>Not checked: under-18 hours (state law), split shifts, span of hours, and anything you and a staff member have agreed in writing.</p>
        {notes.map((b, i) => <p key={i} style={{ margin: '4px 0' }}>{b.text}</p>)}
        {d.pay_notes.map(n => <p key={n} style={{ margin: '4px 0' }}>{n}</p>)}
      </div>}
    </section>
  )
}
