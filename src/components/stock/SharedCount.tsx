'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { runRead } from '@/lib/query/client'
import { saveFetch } from '@/lib/api/save-fetch'
import { doneWords, many, type CountDone as Done } from '@/lib/inventory/stocktake-page'

/**
 * M127 — the shop's one full count, on every stocktake screen. Begun on a phone, carried on at the till, finished in the office: each product
 * is saved as it is counted, and every screen asks again every 10 seconds, so nobody counts the same shelf twice.
 * INV-STOCK-BASELINE — it doubles as the guided first count: things nobody has ever counted come first, one at a time, and the figure the
 * record has is shown only after the number is in.
 */
interface Open { id: string; started_at: string; started_by: string | null; counted: number; people: string[] }
interface Answer { open: Open | null; baseline: { outlet_id: string | null; total: number; counted: number; never_total: number } }
interface Item { id: string; product_name: string; expected_qty: number; counted_qty: number | null; variance: number | null; counted_by?: string | null; never_counted?: boolean }

const box: React.CSSProperties = { background: 'var(--bg-surface)', border: '1px solid color-mix(in srgb, var(--text-primary) 24%, transparent)', borderRadius: 12, padding: 16, marginBottom: 16, color: 'var(--text-primary)' }
const btn = (main = false): React.CSSProperties => ({ minHeight: 44, padding: '10px 16px', borderRadius: 10, border: main ? 'none' : '1px solid color-mix(in srgb, var(--text-primary) 24%, transparent)', background: main ? '#178260' : 'transparent', color: main ? '#fff' : 'var(--text-primary)', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' })
const dim: React.CSSProperties = { fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: '4px 0 0' }
const people = (n: string[]) => (n.length < 2 ? n[0] ?? '' : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1]).replace(/\bYou\b/, 'you')

export default function SharedCount({ outletId, onOpen, onFinished }: { outletId?: string | null; /** The page has its own list for the count: open it there. */ onOpen?: (id: string) => void; onFinished?: () => void }) {
  const ask = useRead<Answer>('/api/pos/stock-takes/open' + (outletId ? '?outlet_id=' + outletId : ''), { what: 'the open count', quiet: true, every: 10_000 })
  const [active, setActive] = useState<string | null>(null), [busy, setBusy] = useState(false), [said, setSaid] = useState('')
  const open = ask.data?.open ?? null, b = ask.data?.baseline
  const { reload } = ask
  useEffect(() => { void reload() }, [reload]) // back from finishing it on this page: the kept answer still says it is open

  async function start() {
    setBusy(true); setSaid('')
    const r = await saveFetch('/api/pos/stock-takes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ outlet_id: outletId ?? null, items: [] }) })
    const d = await r.json().catch(() => null) as { stock_take_id?: string } | null
    setBusy(false)
    if (r.ok && d?.stock_take_id) { if (onOpen) onOpen(d.stock_take_id); else setActive(d.stock_take_id); void ask.reload() }
  }
  const finished = (d: Done | null) => { setActive(null); setSaid(d ? doneWords(d) : 'This count was finished on another screen.'); void ask.reload(); onFinished?.() }

  if (active) return <Counting id={active} onLeave={() => { setActive(null); void ask.reload() }} onDone={finished} />
  if (ask.error && !ask.data) return <div style={box} role="alert"><p style={{ fontSize: 14, margin: 0 }}>Aria could not look for an open count.</p><button style={{ ...btn(), marginTop: 10 }} onClick={() => void ask.reload()}>Try again</button></div>
  if (!b || b.total === 0) return said ? <p role="status" style={box}>{said}</p> : null
  return (
    <div style={box} data-testid="shared-count">
      {said && <p role="status" style={{ fontSize: 14, margin: '0 0 12px', color: 'var(--text-primary)' }}>{said}</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ flex: '1 1 240px', minWidth: 0 }}>
          {open ? <>
            <p style={{ fontSize: 15, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>A full count is open: {open.counted} of {b.total} counted</p>
            <p style={dim}>{open.started_by ? `Started by ${open.started_by === 'You' ? 'you' : open.started_by}` : 'Started'} {new Date(open.started_at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.{open.people.length > 0 && ` Counted so far by ${people(open.people)}.`} You can carry on here.</p>
          </> : b.never_total > 0 ? <>
            <p style={{ fontSize: 15, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>{b.never_total} of {b.total} products have never been counted</p>
            <p style={dim}>Until you count them their stock is a guess, so Aria does not tell you what to order or what is missing. You can stop and carry on any time, on any screen.</p>
          </> : <>
            <p style={{ fontSize: 15, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>Every product has been counted at least once</p>
            <p style={dim}>A full count can be started on one screen and finished on another.</p>
          </>}
        </div>
        <button style={{ ...btn(true), opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => (open ? (onOpen ? onOpen(open.id) : setActive(open.id)) : void start())}>{busy ? 'Starting…' : open ? 'Carry on counting' : b.never_total > 0 && b.counted === 0 ? 'Start the first count' : b.never_total > 0 ? 'Count the rest' : 'Start a full count'}</button>
      </div>
    </div>
  )
}

function Counting({ id, onLeave, onDone }: { id: string; onLeave: () => void; onDone: (d: Done | null) => void }) {
  const [items, setItems] = useState<Item[] | null>(null), [error, setError] = useState(''), [pick, setPick] = useState<string | null>(null), [value, setValue] = useState('')
  const [skipped, setSkipped] = useState<string[]>([]), [find, setFind] = useState(''), [list, setList] = useState(false), [busy, setBusy] = useState(false), [last, setLast] = useState<Item | null>(null), [asking, setAsking] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const load = useCallback(async () => {
    const d = await runRead<{ stock_take?: { status: string }; items?: Item[] }>('/api/pos/stock-takes/' + id, { what: 'the count' }).catch(() => null)
    if (!d?.items) { setError('The count could not be loaded. What was saved is safe.'); return }
    if (d.stock_take?.status !== 'in_progress') { onDone(null); return }
    setError(''); setItems(d.items)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  useEffect(() => { void load(); const t = setInterval(() => void load(), 10_000); return () => clearInterval(t) }, [load])

  const left = (items ?? []).filter(i => i.counted_qty == null)
  const order = [...left].sort((a, b) => Number(skipped.includes(a.id)) - Number(skipped.includes(b.id)) || Number(!!b.never_counted) - Number(!!a.never_counted))
  const now = (items ?? []).find(i => i.id === pick) ?? order[0] ?? null, done = (items?.length ?? 0) - left.length
  const go = (i: Item) => { setPick(i.id); setValue(i.counted_qty != null ? String(i.counted_qty) : ''); setList(false); setFind(''); setTimeout(() => input.current?.focus(), 0) }

  async function save() {
    if (!now || value.trim() === '' || !(Number(value) >= 0)) { setError('Type how many there are. 0 is fine.'); return }
    setBusy(true); setError('')
    const r = await saveFetch('/api/pos/stock-takes/' + id + '/items/' + now.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ counted_qty: Math.round(Number(value)) }) })
    const d = await r.json().catch(() => null) as { item?: { counted_qty: number; expected_qty: number; variance: number } } | null
    setBusy(false)
    if (r.status === 409) { onDone(null); return }
    if (!r.ok || !d?.item) { setError('That number was not saved. It is still here: press Save again.'); return }
    const saved = { ...now, counted_qty: d.item.counted_qty, expected_qty: d.item.expected_qty, variance: d.item.variance, counted_by: 'You' }
    setItems(all => (all ?? []).map(i => (i.id === saved.id ? saved : i))); setLast(saved); setPick(null); setValue(''); setTimeout(() => input.current?.focus(), 0)
  }
  async function finish() {
    setBusy(true)
    const r = await saveFetch('/api/pos/stock-takes/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'completed' }) })
    const d = await r.json().catch(() => null) as Done | null
    setBusy(false)
    if (r.ok) onDone(d); else if (r.status === 409) onDone(null); else { setAsking(false); setError('The count was not finished. Nothing is lost: try again.') }
  }

  const shown = (items ?? []).filter(i => !find || i.product_name.toLowerCase().includes(find.toLowerCase()))
  return (
    <div style={box} data-testid="shared-counting">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <p style={{ fontSize: 15, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }} role="status">{items ? `${done} of ${items.length} counted` : 'Loading the count…'}</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button style={btn()} onClick={onLeave}>Stop for now</button><button style={btn(left.length === 0)} disabled={!done || busy} onClick={() => setAsking(true)}>Finish</button></div>
      </div>
      {error && <p role="alert" style={{ fontSize: 13, color: '#B42318', margin: '10px 0 0' }}>{error}</p>}
      {asking && <div style={{ marginTop: 12, padding: 12, borderRadius: 10, border: '1px solid color-mix(in srgb, var(--text-primary) 24%, transparent)' }}>
        <p style={{ fontSize: 14, margin: '0 0 10px', color: 'var(--text-primary)' }}>{left.length ? `${many(left.length, 'product')} ${left.length === 1 ? 'is' : 'are'} not counted yet. Nothing changes for ${left.length === 1 ? 'it' : 'them'}. ` : ''}Finishing here finishes it on every screen.</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button style={btn(true)} disabled={busy} onClick={() => void finish()}>{busy ? 'Finishing…' : 'Finish the count'}</button><button style={btn()} onClick={() => setAsking(false)}>Keep counting</button></div>
      </div>}
      {items && !asking && now && !list && (
        <form onSubmit={e => { e.preventDefault(); void save() }} style={{ marginTop: 16 }}>
          <label htmlFor="shared-count-qty" style={{ display: 'block', fontSize: 18, fontWeight: 700, overflowWrap: 'anywhere', color: 'var(--text-primary)' }}>{now.product_name}</label>
          <p style={dim}>{now.counted_qty != null ? `Counted as ${now.counted_qty}${now.counted_by ? ` by ${now.counted_by === 'You' ? 'you' : now.counted_by}` : ''}. Saving replaces it.` : now.never_counted ? 'Never counted before. How many are there?' : 'How many are there?'}</p>
          <div style={{ display: 'flex', gap: 8, margin: '12px 0', alignItems: 'center' }}>
            <button type="button" aria-label="One less" style={{ ...btn(), width: 48, padding: 0, fontSize: 20 }} onClick={() => setValue(v => String(Math.max(0, (Number(v) || 0) - 1)))}>−</button>
            <input id="shared-count-qty" ref={input} type="number" inputMode="numeric" min={0} value={value} onChange={e => setValue(e.target.value)} style={{ width: 110, minHeight: 48, textAlign: 'center', fontSize: 22, fontWeight: 700, borderRadius: 10, border: '1px solid color-mix(in srgb, var(--text-primary) 24%, transparent)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontFamily: 'inherit' }} />
            <button type="button" aria-label="One more" style={{ ...btn(), width: 48, padding: 0, fontSize: 20 }} onClick={() => setValue(v => String((Number(v) || 0) + 1))}>+</button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="submit" style={{ ...btn(true), opacity: busy ? 0.6 : 1 }} disabled={busy}>{busy ? 'Saving…' : 'Save and next'}</button>
            <button type="button" style={btn()} onClick={() => { setSkipped(s => [...s.filter(x => x !== now.id), now.id]); setPick(null); setValue('') }}>Skip</button>
            <button type="button" style={btn()} onClick={() => setList(true)}>Find a product</button>
          </div>
        </form>
      )}
      {items && !asking && !now && !list && <p style={{ ...dim, marginTop: 14 }}>Everything is counted. Press Finish. <button style={{ ...btn(), marginLeft: 8 }} onClick={() => setList(true)}>Check the list</button></p>}
      {last && !asking && !list && <p style={{ ...dim, marginTop: 14 }}>Saved: {last.product_name}, {last.counted_qty}. {last.variance === 0 ? 'That matches the record.' : `The record said ${last.expected_qty}.`} <button style={{ background: 'none', border: 'none', color: 'inherit', textDecoration: 'underline', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, minHeight: 32 }} onClick={() => go(last)}>Change it</button></p>}
      {items && list && !asking && <div style={{ marginTop: 14 }}>
        <input aria-label="Find a product" value={find} onChange={e => setFind(e.target.value)} placeholder="Find a product" style={{ width: '100%', boxSizing: 'border-box', minHeight: 44, padding: '8px 12px', fontSize: 16, borderRadius: 10, border: '1px solid color-mix(in srgb, var(--text-primary) 24%, transparent)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontFamily: 'inherit' }} />
        <div style={{ maxHeight: 360, overflowY: 'auto', marginTop: 8 }}>{shown.slice(0, 200).map(i => (
          <button key={i.id} onClick={() => go(i)} style={{ display: 'flex', width: '100%', justifyContent: 'space-between', gap: 12, textAlign: 'left', padding: '12px 4px', minHeight: 44, background: 'none', border: 'none', borderBottom: '1px solid color-mix(in srgb, var(--text-primary) 24%, transparent)', color: 'var(--text-primary)', fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>
            <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{i.product_name}</span><span style={{ color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{i.counted_qty != null ? `${i.counted_qty}${i.counted_by ? ` (${i.counted_by})` : ''}` : i.never_counted ? 'Never counted' : 'Not yet'}</span>
          </button>))}{!shown.length && <p style={dim}>No product with that name.</p>}{shown.length > 200 && <p style={dim}>Showing 200 of {shown.length}. Type a name to find the rest.</p>}</div>
        <button style={{ ...btn(), marginTop: 10 }} onClick={() => setList(false)}>Back to counting</button>
      </div>}
    </div>
  )
}
