'use client'
/** Customers in a card box: the chosen card stands in front, the rest are listed below. */
import EmptyFigure from './EmptyFigure'
import { useState, type ReactNode } from 'react'

export interface CardPerson { id: string; name: string; email: string | null; phone: string | null; group_name?: string | null; loyalty_points: number; total_spend?: number | null; visit_count?: number | null }
const TABS = [['A to D', /^[a-d]/i], ['E to K', /^[e-k]/i], ['L to R', /^[l-r]/i], ['S to Z', /^[s-z]/i]] as const
const $ = (n: number | null | undefined) => '$' + (Number(n) || 0).toFixed(2)
export default function CardBox<P extends CardPerson>({ people, loading, onAdd, chart, actions }: { people: P[]; loading: boolean; onAdd: () => void; chart: (p: P) => ReactNode; actions: (p: P) => ReactNode }) {
  const [at, setAt] = useState<string | null>(null)
  if (loading) return <p className="sp-quiet" role="status">Opening the card box…</p>
  if (!people.length) return <p className="sp-quiet"><EmptyFigure name="Cabinet" />No customers found. <button type="button" className="sp-plain" onClick={onAdd}>Add one</button></p>
  const p = people.find(x => x.id === at) ?? people[0]
  return (
    <div className="sp-people" data-own="">
      <section className="sp-box" aria-label={p.name}>
        <div className="sp-tabs">{TABS.map(([t, re]) => { const first = [...people].sort((a, b) => a.name.localeCompare(b.name)).find(x => re.test(x.name)); return <button key={t} type="button" disabled={!first} aria-pressed={re.test(p.name)} onClick={() => first && setAt(first.id)}>{t}</button> })}</div>
        <div className="sp-card">
          <h2>{p.name}</h2><small>{[p.phone, p.email, p.group_name ?? 'No group'].filter(Boolean).join(', ')}</small>
          <dl><div><dt>Spent</dt><dd>{$(p.total_spend)}</dd></div><div><dt>Visits</dt><dd>{p.visit_count ?? 0}</dd></div><div><dt>Points</dt><dd>{p.loyalty_points ?? 0}</dd></div></dl>
          <div className="sp-spark">{chart(p)}</div><div className="sp-acts">{actions(p)}</div>
        </div>
        <div className="sp-front"><span>{people.length} card{people.length === 1 ? '' : 's'}</span></div>
      </section>
      <ul className="sp-rows">{people.map(x => <li key={x.id}><button type="button" aria-current={x.id === p.id || undefined} onClick={() => { setAt(x.id); document.querySelector('.sp-box')?.scrollIntoView({ block: 'nearest' }) }}><span><b>{x.name}</b><small>{[x.phone || x.email || 'No contact', x.group_name ?? 'no group'].join(', ')}</small></span><span><b>{$(x.total_spend)}</b><small>{x.visit_count ?? 0} visits{(x.loyalty_points ?? 0) > 0 ? `, ${x.loyalty_points} points` : ''}</small></span></button></li>)}</ul>
    </div>
  )
}
