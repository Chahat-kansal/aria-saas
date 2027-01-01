'use client'
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'

/** MS-PRICE — what is in a price set and when it is charged, and prices for buying several. Every price is for ONE. */
export interface SetItem { id: string; product_id: string; outlet_id: string | null; quantity: number; price: number }
export interface SetDates { from: string | null; until: string | null }
const money = (n: number) => 'A$' + (Number(n) || 0).toFixed(2)
const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
/** In plain words, for the list. */
export function whenItApplies(s: SetDates & { is_default: boolean; items: unknown[] }, now = Date.now()): string {
  if (s.is_default) return 'Your normal prices. Nothing is charged from here.'
  if (!s.from) return s.items.length === 0 ? 'Not charged: no items yet.' : 'Not charged: no start date.'
  if (s.until && Date.parse(s.until) <= now) return `Ended ${when(s.until)}.`
  const end = s.until ? ` until ${when(s.until)}` : ', until you stop it'
  return Date.parse(s.from) > now ? `Starts ${when(s.from)}${end}.` : `Charged now${end}.`
}
const box: React.CSSProperties = { minHeight: 44, padding: '0 12px', borderRadius: 8, border: '1px solid var(--divider)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit', boxSizing: 'border-box' }
const btn: React.CSSProperties = { ...box, fontWeight: 700, cursor: 'pointer' }
const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }
type Product = { id: string; name: string; price: number }

function useShop() {
  const products = useRead<{ products: Product[] }>('/api/pos/products').data?.products ?? [], outlets = useRead<{ outlets: Array<{ id: string; name: string }> }>('/api/pos/outlets').data?.outlets ?? []
  const [said, setSaid] = useState<string | null>(null), [busy, setBusy] = useState(false)
  async function save(url: string, method: string, body?: unknown, ok = 'Saved. Open tills follow within 5 minutes.') {
    setBusy(true); setSaid(null)
    const r = await saveFetch(url, { inline: true, method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) }).catch(() => null)
    setBusy(false)
    if (r?.ok) { setSaid(ok); return true }
    setSaid('This was not saved. ' + (((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Try again.')); return false
  }
  return { products, outlets, said, busy, save, name: (id: string) => products.find(p => p.id === id)?.name ?? 'Item no longer sold', at: (id: string | null) => (id ? ` at ${outlets.find(o => o.id === id)?.name ?? 'one outlet'}` : '') }
}
function AddItem({ shop, least, onAdd }: { shop: ReturnType<typeof useShop>; least: number; onAdd: (i: { product_id: string; price: number; quantity: number; outlet_id: string | null }) => Promise<boolean> }) {
  const [name, setName] = useState(''), [price, setPrice] = useState(''), [qty, setQty] = useState(String(least)), [outlet, setOutlet] = useState('')
  const item = shop.products.find(p => p.name.toLowerCase() === name.trim().toLowerCase()), n = Math.floor(Number(qty)), good = !!item && Number(price) > 0 && n >= least, id = 'set-items-' + least
  return (
    <>
      <div style={row}>
        <input aria-label="Item" list={id} placeholder="Item" value={name} onChange={e => setName(e.target.value)} style={{ ...box, flex: 1, minWidth: 160 }} />
        <datalist id={id}>{shop.products.map(p => <option key={p.id} value={p.name} />)}</datalist>
        <label style={{ ...row, gap: 6, fontSize: 14 }}>Buying <input aria-label="How many or more" inputMode="numeric" value={qty} onChange={e => setQty(e.target.value.replace(/\D/g, ''))} style={{ ...box, width: 56, textAlign: 'right' }} /> or more</label>
        <input aria-label="Price for each one" inputMode="decimal" placeholder="Price each" value={price} onChange={e => setPrice(e.target.value.replace(/[^\d.]/g, ''))} style={{ ...box, width: 110, textAlign: 'right' }} />
        {shop.outlets.length > 1 && <select aria-label="Outlet" value={outlet} onChange={e => setOutlet(e.target.value)} style={box}><option value="">All outlets</option>{shop.outlets.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select>}
        <button type="button" disabled={shop.busy || !good} onClick={async () => { if (await onAdd({ product_id: item!.id, price: Number(price), quantity: n, outlet_id: outlet || null })) { setName(''); setPrice(''); setQty(String(least)) } }} style={{ ...btn, opacity: good ? 1 : 0.5 }}>Add</button>
      </div>
      {good && Number(price) >= item!.price && <p style={{ margin: '8px 0 0' }}>The normal price is {money(item!.price)}. Nobody is charged more than that, so this price would not be used.</p>}
      {good && n > 1 && Number(price) < item!.price && <p style={{ margin: '8px 0 0' }}>{n} cost {money(n * Number(price))} instead of {money(n * item!.price)}.</p>}
    </>
  )
}
const Lines = ({ shop, items, remove }: { shop: ReturnType<typeof useShop>; items: SetItem[]; remove: (id: string) => void }) => <ul style={{ listStyle: 'none', margin: '8px 0', padding: 0 }}>{items.map(i => (
  <li key={i.id} style={{ ...row, justifyContent: 'space-between', borderTop: '1px solid var(--divider)' }}>
    <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{shop.name(i.product_id)}{shop.at(i.outlet_id)}: {money(i.price)}{i.quantity > 1 ? ` each, buying ${i.quantity} or more` : ''}</span>
    <button type="button" disabled={shop.busy} aria-label={`Remove ${shop.name(i.product_id)}`} onClick={() => remove(i.id)} style={{ ...btn, border: 'none', background: 'transparent', fontWeight: 500 }}>Remove</button>
  </li>))}</ul>

/** The value of a date-and-time box, in this device's time. */
const local = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) }
export default function PriceSetItems({ set, onSaved }: { set: SetDates & { id: string; is_default: boolean; items: SetItem[] }; onSaved: () => void }) {
  const shop = useShop(), [from, setFrom] = useState(local(set.from)), [until, setUntil] = useState(local(set.until)), url = '/api/pos/price-sets?id=' + set.id
  const go = async (body: unknown, ok?: string) => { const done = await shop.save(url, 'PATCH', body, ok); if (done) onSaved(); return done }
  const iso = (v: string) => (v ? new Date(v).toISOString() : null)
  return (
    <div style={{ padding: 14, fontSize: 14, lineHeight: 1.5 }}>
      <p style={{ margin: '0 0 8px', fontWeight: 600 }}>{whenItApplies(set)}</p>
      <Lines shop={shop} items={set.items} remove={id => void go({ remove_item: id })} />
      <AddItem shop={shop} least={1} onAdd={item => go({ item })} />
      {!set.is_default && set.items.length > 0 && (
        <div style={{ ...row, marginTop: 14, alignItems: 'flex-end' }}>
          <label>Charge from<br /><input type="datetime-local" value={from} onChange={e => setFrom(e.target.value)} style={box} /></label>
          <label>until (empty = until you stop it)<br /><input type="datetime-local" value={until} onChange={e => setUntil(e.target.value)} style={box} /></label>
          <button type="button" disabled={shop.busy} onClick={() => void go({ dates: { from: iso(from) ?? new Date().toISOString(), until: iso(until) } })} style={btn}>{from ? 'Save the dates' : 'Start now'}</button>
          {set.from && <button type="button" disabled={shop.busy} onClick={async () => { if (await go({ dates: { from: null, until: null } }, 'Stopped. Open tills follow within 5 minutes.')) { setFrom(''); setUntil('') } }} style={btn}>Stop charging it</button>}
        </div>
      )}
      {!set.is_default && set.items.length > 0 && <p style={{ margin: '8px 0 0', color: 'var(--text-secondary)' }}>It runs all day between these two. For the same hours every day, like a happy hour, use a timed price.</p>}
      {shop.said && <p role="status" style={{ margin: '8px 0 0' }}>{shop.said}</p>}
    </div>
  )
}

/** Price points: cheaper when somebody buys several of the same item. */
export function BuyingSeveral() {
  const shop = useShop(), read = useRead<{ price_points: Array<SetItem & { product_id: string | null }> }>('/api/pos/price-points')
  const all = (read.data?.price_points ?? []).filter(p => p.product_id), on = all.filter(p => p.quantity > 1) as SetItem[], off = all.length - on.length
  return (
    <section style={{ marginTop: 28, fontSize: 14, lineHeight: 1.5 }}>
      <h2 style={{ fontSize: 14, fontWeight: 700, margin: '0 0 6px' }}>Cheaper when buying several</h2>
      <p style={{ margin: '0 0 8px', color: 'var(--text-secondary)' }}>Charged as soon as that many of the item are on the order, every day, until you remove it.</p>
      {read.error && <p role="alert">These could not be read. Reload the page.</p>}
      <Lines shop={shop} items={on} remove={id => void shop.save('/api/pos/price-points?id=' + id, 'DELETE').then(ok => { if (ok) void read.reload() })} />
      <AddItem shop={shop} least={2} onAdd={async i => { const ok = await shop.save('/api/pos/price-points', 'POST', { ...i, price_set_name: 'Buying several' }); if (ok) void read.reload(); return ok }} />
      {off > 0 && <p style={{ margin: '8px 0 0' }}>{off === 1 ? '1 older price is' : `${off} older prices are`} for one item and do not say when they apply, so they are not charged.</p>}
      {shop.said && <p role="status" style={{ margin: '8px 0 0' }}>{shop.said}</p>}
    </section>
  )
}
