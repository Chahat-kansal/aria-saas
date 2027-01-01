'use client'
/** M33 — what this shop checks. Saving makes a new list from today; earlier days keep the list they had. */
import { useState } from 'react'
import { LIMITS, type ListVersion, type Place, type Side, type Task } from '@/lib/food/record'
import { saveFetch } from '@/lib/api/save-fetch'
import { newId } from '@/lib/staff/offline-clock'
import s from './food.module.css'

type P = Omit<Place, 'limit'> & { limit: string }
const SIDES: Array<[Side, string]> = [['cold', 'Cold'], ['hot', 'Hot'], ['frozen', 'Frozen']]
export default function FoodList({ current, site, siteName, onSaved }: { current: ListVersion | null; site: string | null; siteName: string | null; onSaved: (v: ListVersion[]) => void }) {
  const [places, setPlaces] = useState<P[]>((current?.places ?? []).map(p => ({ ...p, limit: String(p.limit) }))), [tasks, setTasks] = useState<Task[]>(current?.tasks ?? []), [said, setSaid] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const place = (i: number, c: Partial<P>) => setPlaces(l => l.map((p, j) => (j === i ? { ...p, ...c } : p))), task = (i: number, c: Partial<Task>) => setTasks(l => l.map((t, j) => (j === i ? { ...t, ...c } : t)))
  const save = async () => {
    if (places.some(p => !p.name.trim() || p.limit.trim() === '' || Number.isNaN(Number(p.limit))) || tasks.some(t => !t.name.trim())) { setSaid('Give every line a name, and every place a temperature.'); return }
    setBusy(true); setSaid(null)
    try {
      const r = await saveFetch('/api/food-record', { inline: true, method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site, places: places.map(p => ({ ...p, name: p.name.trim(), limit: Number(p.limit) })), tasks: tasks.map(t => ({ ...t, name: t.name.trim() })) }) }), j = await r.json().catch(() => null) as { versions?: ListVersion[]; error?: string } | null
      if (r.ok && j?.versions) onSaved(j.versions); else setSaid(j?.error ?? 'That did not save. Please try again.')
    } catch { setSaid('No connection. The list was not changed.') }
    setBusy(false)
  }
  return (
    <section aria-label="What we check">
      <h2>Places with a temperature{siteName ? ` at ${siteName}` : ''}</h2>
      <p className={s.soft}>The Food Standards Code sets 5°C or colder for cold food and 60°C or hotter for hot food. It gives no number for frozen food, only that it stays frozen: type the one you use.</p>
      {places.map((p, i) => <div key={p.id} className={s.form}><div className={s.two}>
        <label>Name<input value={p.name} maxLength={60} placeholder="Under-bench fridge" onChange={e => place(i, { name: e.target.value })} /></label>
        <label>Kind<select value={p.side} onChange={e => { const side = e.target.value as Side; place(i, { side, limit: LIMITS[side] === null ? '' : String(LIMITS[side]) }) }}>{SIDES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label>{p.side === 'hot' ? 'Hotter than or at, °C' : 'Colder than or at, °C'}<input value={p.limit} autoComplete="off" onChange={e => place(i, { limit: e.target.value.replace(',', '.') })} /></label>
        <label>How often<select value={p.times} onChange={e => place(i, { times: Number(e.target.value) as 1 | 2 })}><option value={1}>Once a day</option><option value={2}>Twice a day</option></select></label>
      </div><button type="button" className={s.link} style={{ justifySelf: 'start' }} onClick={() => setPlaces(l => l.filter((_, j) => j !== i))}>Take off the list</button></div>)}
      <button type="button" onClick={() => setPlaces(l => [...l, { id: newId(), name: '', side: 'cold', limit: '5', times: 1 }])}>Add a place</button>
      <h2>Cleaning and sanitising jobs</h2>
      {tasks.map((t, i) => <div key={t.id} className={s.form}><div style={{ display: 'grid', gap: 12 }}><label>Job<input value={t.name} maxLength={100} placeholder="Sanitise the prep bench" onChange={e => task(i, { name: e.target.value })} /></label><label>How often<select value={t.every} onChange={e => task(i, { every: e.target.value as Task['every'] })}><option value="day">Every day</option><option value="week">Once a week</option></select></label></div><button type="button" className={s.link} style={{ justifySelf: 'start' }} onClick={() => setTasks(l => l.filter((_, j) => j !== i))}>Take off the list</button></div>)}
      <button type="button" onClick={() => setTasks(l => [...l, { id: newId(), name: '', every: 'day' }])}>Add a job</button>
      <p className={s.soft} style={{ marginTop: 20 }}>Staff write these down in their staff app, under Certificates, then Food safety checks. Days before today keep the list they had.</p>
      {said && <p role="alert" className={s.warn}>{said}</p>}
      <div className={s.bar}><button type="button" className={s.main} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save the list'}</button></div>
    </section>
  )
}
