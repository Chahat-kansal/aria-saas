'use client'
/** CANOPY-TOMORROW-1 — the next trading day, ready for one yes. Every line says why it is there, can be changed or left out, and the button says exactly what it does. */
import { useCallback, useEffect, useState } from 'react'
import { orderTotal, yesWords, type PlanDone, type PlanYes, type TomorrowPlan } from '@/lib/canopy/tomorrow-plan'
import { useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { money } from './use-shift'

const list = (l: string[], most = 4) => l.length <= most ? l.join(', ').replace(/, ([^,]*)$/, ' and $1') : `${l.slice(0, most).join(', ')} and ${l.length - most} more`
const wage = (c: number | null) => c === null ? 'no pay rate on file' : `${money(c / 100)} in wages`

export function Tomorrow({ after, onOpen, onDone }: { after: string; onOpen: (route: string, name: string) => void; onDone: () => void }) {
  const read = useReader(), [p, setP] = useState<TomorrowPlan | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState<PlanDone[]>([])
  const [qty, setQty] = useState<Record<string, number>>({}), [off, setOff] = useState<Set<string>>(new Set()), [who, setWho] = useState<Record<string, string>>({}), [from, setFrom] = useState<Record<string, string>>({})
  const load = useCallback(async () => {
    try { const d = await read<TomorrowPlan>(`/api/canopy/tomorrow?after=${after}`, { fresh: true }); setP(d); setErr(''); setQty({}); setOff(new Set()); setWho({}); setFrom({}) } catch { setErr('The next day couldn’t be worked out just now.') }
  }, [read, after])
  useEffect(() => { void load() }, [load])
  const flip = (k: string) => setOff(s => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n })
  if (!p) return <section className="cn-tmr" aria-busy={!err}><h2>{err ? 'The next day' : 'Getting the next day ready…'}</h2>{err && <p className="cn-err" role="alert">{err} <button className="cn-go" onClick={() => void load()}>Try again</button></p>}</section>

  const q = (id: string, n: number) => qty[id] ?? n, picked = (id: string, first?: string) => who[id] ?? first ?? ''
  // What the owner has just said who sells joins that supplier's order, in the list and in what is sent.
  const all = [...p.orders, ...p.suppliers.filter(s => !p.orders.some(o => o.supplier_id === s.supplier_id)).map(s => ({ ...s, lines: [] }))].map(o => ({ ...o, lines: [...o.lines, ...p.no_supplier.filter(l => from[l.id] === o.supplier_id)] })).filter(o => o.lines.length), unknown = p.no_supplier.filter(l => !from[l.id])
  const orders = all.map(o => ({ ...o, lines: o.lines.filter(l => !off.has(l.id) && q(l.id, l.qty) > 0).map(l => ({ ...l, qty: q(l.id, l.qty) })) })).filter(o => o.lines.length)
  const fill = p.gaps.flatMap(g => { const s = picked(g.id, g.picks[0]?.id); return s && s !== 'none' ? [{ id: g.id, staff_id: s }] : [] }), build = p.build.filter(s => !off.has(s.key))
  const sum = orderTotal(orders.flatMap(o => o.lines)), yes = yesWords({ orders: orders.filter(o => o.has_email).length, ring: orders.filter(o => !o.has_email).length, ...sum, people: fill.length + build.length })
  const day = p.label === 'tomorrow' ? 'Tomorrow' : p.label === 'today' ? 'Today' : p.label, sees = [p.usual !== null ? `usually about ${money(p.usual).replace(/\.00$/, '')}` : '', p.bookings?.count ? `${p.bookings.count} ${p.bookings.count === 1 ? 'booking' : 'bookings'}${p.bookings.guests ? ` for ${p.bookings.guests}` : ''}` : ''].filter(Boolean).join(', ')
  const short = p.usual_people !== null && p.on.length + p.gaps.length + p.build.length < p.usual_people
  async function go() {
    setBusy(true); setErr('')
    const body: PlanYes = { date: p!.date, orders: orders.map(o => ({ supplier_id: o.supplier_id, lines: o.lines.map(l => ({ id: l.id, qty: l.qty })) })), fill, build: build.map(({ staff_id, start, end, break_minutes, role, outlet_id }) => ({ staff_id, start, end, break_minutes, role, outlet_id })) }
    const r = await saveFetch('/api/canopy/tomorrow', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null), d = r ? await r.json().catch(() => null) as { done?: PlanDone[]; error?: string } | null : null
    if (r?.ok && d?.done) { setDone(x => [...x, ...d.done!]); await load(); onDone() }
    // No answer is not the same as "nothing happened": look again, so an order that did go is shown as on its way.
    else { await load(); setErr(d?.error ?? 'No answer came back. This is what is still left to do, so check it before you press again.') }
    setBusy(false)
  }
  return <section className="cn-tmr" aria-label={`${day}, ready for you`}>
    <h2>{yes ? `${day} is ready for your yes` : done.length ? `${day} is sorted` : day}</h2>{(sees || p.skipped) && <p>{p.skipped ? `You’re closed before then. ` : ''}{sees && sees[0].toUpperCase() + sees.slice(1) + '.'}</p>}
    {done.length > 0 && <ul className="cn-did" role="status">{done.map((d, i) => <li key={i} className={d.ok ? '' : 'bad'}>{d.text}</li>)}</ul>}
    <div className="cn-two">
      <div><h3>To order</h3>
        {all.map(o => <fieldset key={o.supplier_id} disabled={busy}><legend>{o.supplier}<span>{o.has_email ? 'by email' : 'no email on file: ring it through'}{o.takes ? `, takes orders ${o.takes}` : ''}{o.arrives ? `, delivers ${o.arrives}` : ''}</span></legend>
          {o.lines.map(l => { const v = q(l.id, l.qty), on = !off.has(l.id); return <div key={l.id} className={on ? 'cn-l' : 'cn-l off'}><label><input type="checkbox" checked={on} onChange={() => flip(l.id)} /><span><b>{l.name}</b><small>{l.why}</small></span></label>
            <span className="cn-q"><button type="button" aria-label={`Fewer ${l.name}`} disabled={!on || v <= 1} onClick={() => setQty(x => ({ ...x, [l.id]: Math.max(1, v - l.step) }))}>−</button><input inputMode="numeric" aria-label={`How many ${l.name}`} disabled={!on} value={v || ''} onChange={e => setQty(x => ({ ...x, [l.id]: Math.min(9999, Number(e.target.value.replace(/\D/g, '')) || 0) }))} /><button type="button" aria-label={`More ${l.name}`} disabled={!on} onClick={() => setQty(x => ({ ...x, [l.id]: Math.min(9999, v + l.step) }))}>+</button></span>
            <em>{l.cost === null ? 'no price' : money(l.cost * v)}</em></div> })}</fieldset>)}
        {!all.length && !p.unread.includes('stock') && <p>{p.on_the_way.length || p.to_ring.length || p.no_supplier.length ? 'Nothing else to order.' : 'Nothing is running low.'}</p>}
        {p.on_the_way.length > 0 && <p>Already on the way: {list(p.on_the_way)}.</p>}{p.to_ring.length > 0 && <p>Written up, still to ring through: {list(p.to_ring)}. <button className="cn-go" onClick={() => onOpen('/pos/suppliers', 'Suppliers')}>Open suppliers</button></p>}
        {unknown.length > 0 && <fieldset disabled={busy}><legend>Who sells you {unknown.length === 1 ? 'this' : 'these'}?<span>{p.suppliers.length ? 'pick once, and I’ll remember' : 'you have no suppliers yet'}</span></legend>
          {unknown.length > 1 && p.suppliers.length > 0 && <div className="cn-pick">{p.suppliers.slice(0, 6).map(s => <button type="button" key={s.supplier_id} onClick={() => setFrom(f => ({ ...f, ...Object.fromEntries(unknown.map(l => [l.id, s.supplier_id])) }))}><b>All from {s.supplier}</b></button>)}</div>}
          {unknown.map(l => <div key={l.id} className="cn-l"><span className="cn-nm"><b>{l.name}</b><small>{l.why}</small></span>{p.suppliers.length > 0 && <select aria-label={`Who sells you ${l.name}`} value="" onChange={e => setFrom(f => ({ ...f, [l.id]: e.target.value }))}><option value="" disabled>Choose</option>{p.suppliers.map(s => <option key={s.supplier_id} value={s.supplier_id}>{s.supplier}</option>)}</select>}</div>)}
          <button type="button" className="cn-go" onClick={() => onOpen('/pos/suppliers', 'Suppliers')}>Add a supplier</button></fieldset>}<button className="cn-go" onClick={() => onOpen('/pos/agents/reorder', 'Reorder')}>Open the full order list</button></div>
      <div><h3>Who’s on</h3>
        {p.on.map((s, i) => <p key={i} className="cn-on"><b>{s.name}</b> {s.when}</p>)}
        {p.gaps.map(g => <fieldset key={g.id} disabled={busy}><legend>{g.title}<span>{g.when}</span></legend>{g.picks.length ? <div className="cn-pick" role="group" aria-label={`Who takes it: ${g.title}`}>{g.picks.map(x => <button type="button" key={x.id} aria-pressed={picked(g.id, g.picks[0].id) === x.id} onClick={() => setWho(w => ({ ...w, [g.id]: x.id }))}><b>{x.first}</b><small>{[wage(x.cost_cents), x.note].filter(Boolean).join(', ')}</small></button>)}<button type="button" aria-pressed={who[g.id] === 'none'} onClick={() => setWho(w => ({ ...w, [g.id]: 'none' }))}><b>Leave it</b><small>nobody yet</small></button></div> : <p>Nobody on the team is free for it.</p>}</fieldset>)}
        {p.build.length > 0 && <fieldset disabled={busy}><legend>Nobody is rostered yet<span>from your hours, your sales and who is free</span></legend>{p.build.map(s => <div key={s.key} className={off.has(s.key) ? 'cn-l off' : 'cn-l'}><label><input type="checkbox" checked={!off.has(s.key)} onChange={() => flip(s.key)} /><span><b>{s.name}</b><small>{s.when}{s.role ? `, ${s.role}` : ''}</small></span></label><em>{s.cost_cents === null ? 'no pay rate' : money(s.cost_cents / 100)}</em></div>)}</fieldset>}
        {!p.on.length && !p.gaps.length && !p.build.length && !p.unread.includes('the roster') && <p>{p.roster_note ?? 'Nobody is rostered.'}</p>}
        {short && <p>You usually have {p.usual_people} on.</p>}<button className="cn-go" onClick={() => onOpen('/dashboard/staff/roster', 'Roster')}>Open the roster</button></div>
    </div>
    {p.unread.length > 0 && <p className="cn-err">Couldn’t be read just now: {list(p.unread)}. <button className="cn-go" onClick={() => void load()}>Try again</button></p>}
    {err && <p className="cn-err" role="alert">{err}</p>}
    {yes && <div className="cn-yes"><button className="os-btn os-hot" disabled={busy} onClick={() => void go()}>{busy ? 'Doing it…' : yes}</button><small>Nothing is sent or saved until you press this.</small></div>}
  </section>
}
