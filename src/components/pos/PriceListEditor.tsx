'use client'
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'

interface List { id: string; is_active: boolean; customer_group_ids?: string[] | null }
/** M107 — who a price list is for, and what is on it. The page could make a list, but not give it a price or a group. */
export default function PriceListEditor({ list, onSaved }: { list: List; onSaved: (change?: Partial<List>) => void }) {
  const groups = useRead<{ groups: Array<{ id: string; name: string }> }>('/api/pos/customer-groups').data?.groups ?? []
  const products = useRead<{ products: Array<{ id: string; name: string; price: number }> }>('/api/pos/products').data?.products ?? []
  const [name, setName] = useState(''), [price, setPrice] = useState(''), [said, setSaid] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const on = list.customer_group_ids ?? [], item = products.find(p => p.name.toLowerCase() === name.trim().toLowerCase())
  async function save(url: string, method: 'POST' | 'PATCH', body: unknown, change?: Partial<List>) {
    setBusy(true); setSaid(null)
    const r = await saveFetch(url, { inline: true, method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    setBusy(false)
    if (r?.ok) { setSaid('Saved.'); onSaved(change); return true }
    setSaid('This was not saved. ' + (((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Try again.')); return false
  }
  const change = (c: Partial<List>) => void save('/api/pos/price-lists?id=' + list.id, 'PATCH', c, c)
  const box = 'min-h-[44px] px-3 rounded-xl text-sm border border-[rgba(0,0,0,.12)] bg-white text-[#1a1a16]'
  return (
    <div className="px-5 py-4 border-b border-[rgba(0,0,0,.06)] text-sm text-[#1a1a16]">
      <label className="flex items-center gap-2 min-h-[44px]"><input type="checkbox" className="w-5 h-5" disabled={busy} checked={list.is_active} onChange={e => change({ is_active: e.target.checked })} />Charge this list at the till</label>
      {groups.length > 0 && <fieldset className="mt-1"><legend className="font-medium">Groups on this list</legend><div className="flex flex-wrap gap-x-4">{groups.map(g => <label key={g.id} className="flex items-center gap-2 min-h-[44px]"><input type="checkbox" className="w-5 h-5" disabled={busy} checked={on.includes(g.id)} onChange={e => change({ customer_group_ids: e.target.checked ? [...on, g.id] : on.filter(x => x !== g.id) })} />{g.name}</label>)}</div></fieldset>}
      <p className="text-[rgba(26,26,22,.65)] my-2">{on.length === 0 ? 'No group is on this list, so only customers put on it by name get it: open the customer and press Edit.' : 'Customers can also be put on it by name: open the customer and press Edit.'}</p>
      <div className="flex flex-wrap gap-2 items-center">
        <input aria-label="Item" list="price-list-items" placeholder="Item" value={name} onChange={e => setName(e.target.value)} className={box + ' flex-1 min-w-[180px]'} />
        <datalist id="price-list-items">{products.map(p => <option key={p.id} value={p.name} />)}</datalist>
        <input aria-label="Price on this list" inputMode="decimal" placeholder="Price" value={price} onChange={e => setPrice(e.target.value.replace(/[^\d.]/g, ''))} className={box + ' w-24 text-right'} />
        <button type="button" disabled={busy || !item || !(Number(price) > 0)} onClick={async () => { if (await save('/api/pos/price-lists', 'POST', { item: { price_list_id: list.id, product_id: item!.id, price: Number(price) } })) { setName(''); setPrice('') } }} className="min-h-[44px] px-4 rounded-xl font-semibold text-white disabled:opacity-40" style={{ background: '#2D5240' }}>Add or change</button>
      </div>
      {item && Number(price) >= item.price && <p className="mt-2">The normal price is A${Number(item.price).toFixed(2)}. Nobody is charged more than that, so this price would not be used.</p>}
      {said && <p role="status" className="mt-2">{said}</p>}
    </div>
  )
}
