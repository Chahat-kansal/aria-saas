'use client'
/**
 * M34 — closing the day, from Close register. One short walk: each step does the real thing or is skipped with a reason, and it
 * ends on one page. What is done is on this till first (register-outbox.ts), so nothing here waits for a connection, and the
 * walk is kept: leave it to take a payment, come back, and it is where it was.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { allAnswered, fresh, leftOf, money, newWalk, reportLines, stepsFor, TITLES, WASTE_WHY, type Act, type DayNow, type DayReport, type StepKey, type Walk } from '@/lib/pos/close-day'
import { writeDown, type RegisterOutbox } from '@/lib/pos/register-outbox'
import { remembered } from '@/lib/pos/till-memory'
import { terminalActions } from '@/lib/pos/terminal-store/actions'
import ClosingPage, { GREEN, INK, LIGHT, LINE, SOFT, WARN } from './ClosingPage'

const URL_ = '/api/pos/close-day', KEY = 'aria_pos_closing:'
const DENOMS = [100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05]
const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })
/** While a register is open the till keeps the lists the walk needs, for a closing with no signal. Never at the start, never on a sale. */
function useClosingLists(registerOpen: boolean) {
  useEffect(() => {
    if (!registerOpen) return
    const look = () => { if (navigator.onLine !== false) remembered(URL_).catch(() => {}) }
    const first = setTimeout(look, 5 * 60_000), then = setInterval(look, 15 * 60_000)
    return () => { clearTimeout(first); clearInterval(then) }
  }, [registerOpen])
}
/** The register this walk closes. Kept here because it is gone from the till once it is closed. `?closeday` = opened from the Close register page. */
export function useCloseDay<R extends { id: string }>(register: R | null): [R | null, (r: R | null) => void] {
  const [closing, setClosing] = useState<R | null>(null), asked = useRef(false)
  useClosingLists(!!register)
  useEffect(() => { if (!register || asked.current) return; asked.current = true; if (new URLSearchParams(window.location.search).get('closeday')) setClosing(register) }, [register])
  return [closing, setClosing]
}
interface Props {
  register: { id: string; opening_float: number; opened_at: string }
  businessId: string | null; staff: { id: string | null; name: string | null }
  items: Array<{ id: string; name: string }>; outbox: RegisterOutbox
  onTables?: () => void; onClosed: (kept: boolean) => void; onLeave: () => void
}
const box: React.CSSProperties = { minHeight: 44, padding: '0 12px', borderRadius: 10, border: `1px solid ${LINE}`, background: '#fff', color: INK, fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box' }
const btn: React.CSSProperties = { ...box, fontSize: 15, fontWeight: 600, cursor: 'pointer' }
const main: React.CSSProperties = { ...btn, background: GREEN, borderColor: GREEN, color: '#fff' }
const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }
const line: React.CSSProperties = { ...row, justifyContent: 'space-between', borderTop: `1px solid ${LINE}`, padding: '6px 0', minHeight: 44 }
const num = (v: string) => v.replace(/[^\d.-]/g, '')

export default function CloseDay({ register, businessId, staff, items, outbox, onTables, onClosed, onLeave }: Props) {
  const key = KEY + register.id
  const [walk, setWalk] = useState<Walk>(() => { try { return { ...newWalk(), ...JSON.parse(localStorage.getItem(key) ?? '{}') } } catch { return newWalk() } })
  const latest = useRef<DayNow | null>(null), [day, setDay] = useState<DayNow | null>(null), [reading, setReading] = useState(true), [old, setOld] = useState(false)
  const [open, setOpen] = useState<StepKey | null>('drawer'), [skipping, setSkipping] = useState(false), [why, setWhy] = useState(''), [said, setSaid] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const [page, setPage] = useState<DayReport | null>(null)
  const live = useRef(walk); live.current = walk
  const change = useCallback((c: Partial<Walk>) => { const next = { ...live.current, ...c }; live.current = next; setWalk(next); try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* it stays on the screen */ } }, [key])
  const read = useCallback(async () => {
    setReading(true)
    const take = (d: DayNow | null) => { const now = fresh(d, ymd()); if (now) { latest.current = now; setDay(now) } setOld(!now || Date.now() - Date.parse(now.at) > 5 * 60_000); setReading(false) }
    const asked = remembered(URL_).then(async r => (r.ok ? await r.json() as DayNow : null)).catch(() => null)
    // A till is never kept waiting: after 8 seconds staff look for themselves. An answer that comes later is still used.
    let t: ReturnType<typeof setTimeout> | undefined
    await Promise.race([asked, new Promise<void>(go => { t = setTimeout(() => { setOld(true); setReading(false); go() }, 8000) })])
    clearTimeout(t); void asked.then(take)
  }, [])
  useEffect(() => { void read() }, [read])

  const steps = stepsFor(day, walk), at = (k: StepKey) => steps.find(s => s.key === k)
  const next = (from: StepKey, w = live.current) => { const list = stepsFor(day, w), i = list.findIndex(s => s.key === from); setSkipping(false); setWhy(''); setSaid(null); setOpen([...list.slice(i + 1), ...list.slice(0, i)].find(s => s.state === 'todo')?.key ?? null) }
  const finish = (k: StepKey) => { const { [k]: _s, ...skipped } = live.current.skipped; change({ done: [...new Set([...live.current.done, k])], skipped }); next(k) }
  const skip = (k: StepKey) => { change({ done: live.current.done.filter(x => x !== k), skipped: { ...live.current.skipped, [k]: why.trim().replace(/\.$/, '') } }); next(k) }
  /** Sent now if it can be; otherwise kept here and sent in order later. Resolves to true when it counts as done on this till. */
  async function act(entry: Act, label: string, body: Record<string, unknown>): Promise<boolean> {
    if (!businessId) return false
    setBusy(true); setSaid(null)
    const ref = crypto.randomUUID(), when = new Date().toISOString(), note = { entry, reason: label, pos_user_id: staff.id, metadata: { act: body, label, session_id: register.id } }
    let t: ReturnType<typeof setTimeout> | undefined
    const r = navigator.onLine === false ? null : await Promise.race([terminalActions.writeDown({ ...note, ref, at: when }), new Promise<null>(no => { t = setTimeout(() => no(null), 8000) })]).catch(() => null)
    clearTimeout(t)
    const refused = r && r.status >= 400 && r.status < 500 && ![401, 408, 429].includes(r.status) ? String(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'It was not saved.') : null
    setBusy(false)
    if (refused) { setSaid(refused); return false }
    if (!r?.ok) { writeDown({ ...note, business_id: businessId, ref, at: when, metadata: { ...note.metadata, late: true } }); outbox.pump(); setSaid('Kept on this till. It is sent when the connection is back.') }
    return true
  }
  async function close() {
    setBusy(true); setSaid(null)
    const counted = walk.counted !== null && walk.skipped.drawer === undefined, offline = navigator.onLine === false
    let kept = false
    if (counted) {
      const r = await outbox.close({ session_id: register.id, closing_float: walk.counted! }).catch(() => ({ error: 'The register could not be closed. Try again.', kept: false }))
      if (r.error) { setSaid(r.error); setBusy(false); return }
      kept = !!r.kept
    }
    const lines = reportLines(latest.current, live.current, register.opening_float || 0), ref = crypto.randomUUID(), look = lines.filter(l => l.look)
    const report: DayReport = { at: new Date().toISOString(), by: staff.name, session_id: register.id, register_closed: counted, counted: walk.counted, float: register.opening_float || 0, with_signal: !offline && !kept, lines }
    if (businessId) writeDown({ business_id: businessId, entry: 'day_closed', reason: (look.length === 0 ? 'Every step was done.' : `To look at: ${look.map(l => l.title.toLowerCase()).join(', ')}.`) + (counted ? '' : ' The register was left open.'), amount: walk.counted, pos_user_id: staff.id, ref, at: report.at, metadata: { session_id: register.id, report } })
    outbox.pump()
    try { localStorage.removeItem(key) } catch { /* the register id is not used again */ }
    setPage(report); setBusy(false)
    if (counted) onClosed(kept)
  }

  const shell = (children: React.ReactNode) => <div role="dialog" aria-modal="true" aria-label="Close the day" data-added="m34" data-own style={{ ...LIGHT, position: 'fixed', inset: 0, zIndex: 60, background: '#fafaf6', overflowY: 'auto', fontFamily: 'inherit' }}><div style={{ maxWidth: 560, margin: '0 auto', padding: '16px 16px 32px', fontSize: 15, lineHeight: 1.5 }}>{children}</div></div>
  if (page) return shell(<><ClosingPage report={page} /><button type="button" onClick={onLeave} style={{ ...main, width: '100%', marginTop: 12 }}>Done</button></>)
  const cannot = <p style={{ margin: '0 0 8px', color: WARN }}>{reading ? 'Looking…' : 'This list cannot be read with no connection. Have a look yourself.'}</p>
  const doneText = (k: StepKey) => (k === 'tables' && at(k)?.left === null ? 'I looked, none are open' : k === 'orders' && at(k)?.left === null ? 'I looked, none are left' : k === 'clock' && at(k)?.left === null ? 'I asked, nobody is' : k === 'waste' ? (walk.waste.length ? 'That is all' : 'No waste') : k === 'prep' ? 'The list is right' : 'Done')
  /** Nobody can answer for a list that is still on its way: it would be skipped, and then turn out to have people on it. */
  const waits = (k: StepKey) => reading && !day && ['tables', 'orders', 'clock', 'temps', 'prep'].includes(k)
  const may = (k: StepKey) => (k === 'drawer' ? walk.counted !== null : k === 'waste' || k === 'prep' ? true : k === 'temps' ? at(k)?.left === 0 || (at(k)?.left === null && walk.temps.length > 0) : !reading && !at(k)?.left)
  const body: Record<StepKey, () => React.ReactNode> = {
    drawer: () => <Drawer float={register.opening_float || 0} value={walk.counted} onCount={counted => change({ counted })} />,
    tables: () => { const t = leftOf.tables(day, walk), p = leftOf.parked(day, walk); return <>{(!t || !p) && cannot}{[...(t ?? []).map(x => ({ ...x, n: x.left })), ...(p ?? []).map(x => ({ ...x, n: x.total }))].map(x => <div key={x.id} style={line}><span>{x.label}</span><strong>{money(x.n)}</strong></div>)}{((t?.length ?? 0) + (p?.length ?? 0) > 0) && <div style={{ ...row, marginTop: 8 }}><button type="button" onClick={onTables ?? onLeave} style={btn}>Go to the till and finish them</button><button type="button" disabled={reading} onClick={() => void read()} style={btn}>Check again</button></div>}</> },
    orders: () => <>{!leftOf.orders(day, walk) && cannot}{leftOf.orders(day, walk)?.map(o => <div key={o.id} style={line}><span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{o.label}<br /><span style={{ color: SOFT }}>{o.status}</span></span><button type="button" disabled={busy} style={btn} onClick={async () => { if (await act('closing_collected', o.label, { id: o.id })) change({ handled: [...live.current.handled, o.id], collected: [...live.current.collected, o.label] }) }}>It was collected</button></div>)}</>,
    clock: () => <>{!leftOf.on(day, walk) && cannot}{leftOf.on(day, walk)?.map(p => <div key={p.id} style={line}><span style={{ flex: 1, minWidth: 0 }}>{p.name}<br /><span style={{ color: SOFT }}>since {clock(p.since)}</span></span><button type="button" disabled={busy} style={btn} onClick={async () => { if (await act('closing_clock_out', p.name, { id: p.id })) change({ handled: [...live.current.handled, p.id], clocked: [...live.current.clocked, p.name] }) }}>Clock out now</button></div>)}</>,
    waste: () => <>{walk.waste.map((w, i) => <div key={i} style={line}><span>{w.qty} {w.name}</span><span style={{ color: SOFT }}>{WASTE_WHY[w.why]}</span></div>)}<Pick items={items} label="What was thrown out" why busy={busy} onAdd={async (p, qty, reason) => { const ok = await act('closing_waste', `${qty} ${p.name}`, { product_id: p.id, qty, why: reason }); if (ok) change({ waste: [...live.current.waste, { name: p.name, qty, why: reason }] }); return ok }} /></>,
    temps: () => <Temps places={leftOf.temps(day, walk) ?? []} taken={walk.temps} busy={busy} onSave={async (place, reading, limit) => { const ok = await act('closing_temp', `${place} ${reading}°C`, { place, reading, limit }); if (ok) change({ temps: [...live.current.temps, { place, reading, limit }] }); return ok }} />,
    prep: () => <>{[...new Map([...(day?.prep?.items ?? []), ...walk.prep].map(p => [p.product_id, p])).values()].map(p => <div key={p.product_id} style={line}><span>{p.name}</span><strong>{p.qty}</strong></div>)}{!day?.prep && !reading && <p style={{ margin: '0 0 8px', color: WARN }}>The list for tomorrow cannot be read with no connection. What you add here is added to it.</p>}<Pick items={items} label="What to make tomorrow" busy={busy} onAdd={async (p, qty) => { const ok = await act('closing_prep', `${qty} ${p.name}`, { product_id: p.id, qty, ...(day ? { date: day.tomorrow } : {}) }); if (ok) change({ prep: [...live.current.prep.filter(x => x.product_id !== p.id), { product_id: p.id, name: p.name, qty }] }); return ok }} /></>,
  }
  return shell(
    <>
      <div style={{ ...row, justifyContent: 'space-between' }}><h1 style={{ color: INK, fontSize: 22, fontWeight: 700, margin: 0 }}>Close the day</h1><button type="button" onClick={onLeave} style={{ ...btn, border: 'none', background: 'transparent' }}>Later</button></div>
      {old && !reading && <p role="status" style={{ margin: '4px 0 0', color: WARN }}>{day ? `These lists are from ${clock(day.at)}. There is no newer one on this till.` : 'This till has no lists from today. You can still close.'}</p>}
      {steps.map(s => {
        const here = open === s.key, state = s.state === 'done' ? 'Done' : s.state === 'clear' ? 'Nothing left' : s.state === 'skipped' ? `Skipped: ${walk.skipped[s.key]}` : s.key === 'drawer' || s.key === 'waste' || s.key === 'prep' ? '' : s.left === null ? (reading ? 'Looking…' : 'Not checked') : `${s.left} left`
        return (
          <section key={s.key} style={{ borderTop: `1px solid ${LINE}`, marginTop: here ? 8 : 0 }}>
            <button type="button" aria-expanded={here} onClick={() => { setSkipping(false); setSaid(null); setOpen(here ? null : s.key) }} style={{ width: '100%', minHeight: 52, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, background: 'transparent', border: 'none', padding: 0, color: INK, fontSize: 16, fontWeight: 700, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
              <span style={{ color: INK }}>{s.title}</span><span style={{ fontSize: 14, fontWeight: 500, color: s.state === 'skipped' ? WARN : s.state === 'todo' ? SOFT : GREEN, textAlign: 'right' }}>{state}</span>
            </button>
            {here && <div style={{ paddingBottom: 14 }}>
              {body[s.key]()}
              {said && <p role="status" style={{ margin: '8px 0 0' }}>{said}</p>}
              {skipping ? <div style={{ ...row, marginTop: 10 }}><input aria-label="Why is it skipped?" placeholder="Why?" autoFocus value={why} maxLength={120} onChange={e => setWhy(e.target.value)} style={{ ...box, flex: 1, minWidth: 160 }} /><button type="button" disabled={!why.trim()} onClick={() => skip(s.key)} style={{ ...btn, opacity: why.trim() ? 1 : 0.5 }}>Skip it</button></div>
                : !waits(s.key) && <div style={{ ...row, marginTop: 10 }}>{may(s.key) && <button type="button" disabled={busy} onClick={() => finish(s.key)} style={main}>{doneText(s.key)}</button>}<button type="button" disabled={busy} onClick={() => setSkipping(true)} style={btn}>Skip</button></div>}
            </div>}
          </section>
        )
      })}
      <div style={{ borderTop: `1px solid ${LINE}`, paddingTop: 14 }}>
        {said && open === null && <p role="alert" style={{ margin: '0 0 8px', color: WARN }}>{said}</p>}
        {allAnswered(steps) ? <button type="button" disabled={busy} onClick={() => void close()} style={{ ...main, width: '100%', minHeight: 52 }}>{busy ? 'Closing…' : walk.skipped.drawer !== undefined ? 'Finish. The register stays open' : `Close the register with ${money(walk.counted ?? 0)}`}</button>
          : <p style={{ margin: 0, color: SOFT }}>Still to answer: {steps.filter(s => s.state === 'todo').map(s => TITLES[s.key].toLowerCase()).join(', ')}.</p>}
      </div>
    </>)
}

function Drawer({ float, value, onCount }: { float: number; value: number | null; onCount: (n: number | null) => void }) {
  const [n, setN] = useState<Record<string, string>>({}), [total, setTotal] = useState(value === null ? '' : String(value))
  const count = (d: number, v: string) => { const next: Record<string, string> = { ...n, [d]: v.replace(/\D/g, '') }; setN(next); const any = Object.values(next).some(Boolean), sum = Math.round(DENOMS.reduce((s, x) => s + x * (Number(next[x]) || 0), 0) * 100) / 100; setTotal(any ? sum.toFixed(2) : ''); onCount(any ? sum : null) }
  return (
    <>
      <p style={{ margin: '0 0 8px', color: SOFT }}>Count everything in the drawer, the {money(float)} float too.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 8 }}>{DENOMS.map(d => <label key={d} style={{ ...row, flexWrap: 'nowrap', justifyContent: 'space-between' }}><span>{d >= 1 ? `$${d}` : `${Math.round(d * 100)}c`}</span><input aria-label={d >= 1 ? `How many $${d}` : `How many ${Math.round(d * 100)} cents`} inputMode="numeric" value={n[d] ?? ''} onChange={e => count(d, e.target.value)} style={{ ...box, width: 76, textAlign: 'right' }} /></label>)}</div>
      <label style={{ ...row, marginTop: 10, fontWeight: 700 }}>In the drawer A$<input aria-label="Total in the drawer" inputMode="decimal" value={total} onChange={e => { const v = e.target.value.replace(/[^\d.]/g, ''); setN({}); setTotal(v); onCount(v !== '' && Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : null) }} style={{ ...box, width: 130, textAlign: 'right', fontWeight: 700 }} /></label>
    </>
  )
}
function Pick({ items, label, why, busy, onAdd }: { items: Props['items']; label: string; why?: boolean; busy: boolean; onAdd: (p: { id: string; name: string }, qty: number, why: string) => Promise<boolean> }) {
  const [name, setName] = useState(''), [qty, setQty] = useState('1'), [reason, setReason] = useState('spoilage')
  const item = items.find(p => p.name.toLowerCase() === name.trim().toLowerCase()), n = Math.floor(Number(qty)), id = 'closing-' + (why ? 'waste' : 'prep')
  return (
    <div style={{ ...row, marginTop: 6 }}>
      <input aria-label={label} placeholder={label} list={id} value={name} onChange={e => setName(e.target.value)} style={{ ...box, flex: 1, minWidth: 180 }} />
      <datalist id={id}>{items.map(p => <option key={p.id} value={p.name} />)}</datalist>
      <input aria-label="How many" inputMode="numeric" value={qty} onChange={e => setQty(e.target.value.replace(/\D/g, ''))} style={{ ...box, width: 64, textAlign: 'right' }} />
      {why && <select aria-label="Why" value={reason} onChange={e => setReason(e.target.value)} style={box}>{Object.entries(WASTE_WHY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}
      <button type="button" disabled={busy || !item || !(n > 0)} onClick={async () => { if (await onAdd({ id: item!.id, name: item!.name }, n, reason)) { setName(''); setQty('1') } }} style={{ ...btn, opacity: item && n > 0 ? 1 : 0.5 }}>Add</button>
    </div>
  )
}
function Temps({ places, taken, busy, onSave }: { places: Array<{ name: string; limit: number | null }>; taken: Walk['temps']; busy: boolean; onSave: (place: string, reading: number, limit: number | null) => Promise<boolean> }) {
  const [v, setV] = useState<Record<string, string>>({}), [place, setPlace] = useState('')
  const good = (k: string) => (v[k] ?? '').trim() !== '' && Number.isFinite(Number(v[k])), field = (k: string, name: string) => <input aria-label={`Temperature of ${name}`} placeholder="°C" inputMode="text" value={v[k] ?? ''} onChange={e => setV({ ...v, [k]: num(e.target.value) })} style={{ ...box, width: 76, textAlign: 'right' }} />
  const save = (k: string, name: string, limit: number | null) => <button type="button" disabled={busy || !good(k) || !name} onClick={async () => { if (await onSave(name, Number(v[k]), limit)) { setV({ ...v, [k]: '' }); if (k === '') setPlace('') } }} style={{ ...btn, opacity: good(k) && name ? 1 : 0.5 }}>Save</button>
  return (
    <>
      {taken.map((t, i) => <div key={i} style={line}><span>{t.place}</span><strong style={{ color: t.limit !== null && t.reading > t.limit ? WARN : INK }}>{t.reading}°C{t.limit !== null && t.reading > t.limit ? `, over ${t.limit}°C` : ''}</strong></div>)}
      {places.map(p => <div key={p.name} style={line}><span style={{ flex: 1, minWidth: 0 }}>{p.name}{p.limit !== null && <><br /><span style={{ color: SOFT }}>no warmer than {p.limit}°C</span></>}</span>{field(p.name, p.name)}{save(p.name, p.name, p.limit)}</div>)}
      <div style={{ ...row, marginTop: 8 }}><input aria-label="Another fridge or freezer" placeholder="Another fridge or freezer" value={place} onChange={e => setPlace(e.target.value)} style={{ ...box, flex: 1, minWidth: 160 }} />{field('', place || 'another one')}{save('', place.trim(), null)}</div>
    </>
  )
}
