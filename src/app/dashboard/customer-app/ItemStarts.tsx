'use client'
/** ITEM-STARTS — the owner picks an item and sets what it starts with and what each option adds. */
import { useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { saveFetch } from '@/lib/api/save-fetch'
import { LiveFood } from '@/components/cx/LiveFood'
import { foodPicture } from '@/lib/cx/food-picture'
import { oneOnly, opensAt } from '@/lib/cx/item-starts'

export interface StartsData {
  products: Array<{ id: string; name: string; description: string | null; price: number }>
  groups: Array<{ id: string; name: string; selection_type?: string | null; max_selections?: number | null }>
  options: Array<{ id: string; name: string; group_id: string; price?: number; is_default?: boolean | null }>
  links: Array<{ product_id: string; group_id: string; max?: number | null }>
}
interface Row { id: string | null; name: string; on: boolean; price: string; gone?: boolean }
const money = (n: number) => '$' + (Number(n) || 0).toFixed(2)
const dollars = (s: string) => Math.round((Number(s) || 0) * 100) / 100
type Look = Record<'input' | 'btn' | 'main' | 'small', React.CSSProperties>

export function ItemStarts({ d, look, onSaved, Switch }: { d: StartsData; look: Look; /** Reads the saved lists again. */ onSaved: () => Promise<void>; Switch: React.ComponentType<{ on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }> }) {
  const [item, setItem] = useState(''), [rows, setRows] = useState<Record<string, Row[]>>({}), [scope, setScope] = useState<Record<string, 'item' | 'all'>>({}), [busy, setBusy] = useState(''), [done, setDone] = useState('')
  const p = d.products.find(x => x.id === item)
  const lists = useMemo(() => d.links.filter(l => l.product_id === item).flatMap(l => { const g = d.groups.find(x => x.id === l.group_id); return g ? [{ ...g, max: l.max ?? g.max_selections ?? 1 }] : [] }), [d, item])
  const fresh = (groupId: string): Row[] => d.options.filter(o => o.group_id === groupId).map(o => ({ id: o.id, name: o.name, on: !!o.is_default, price: (Number(o.price) || 0).toFixed(2) }))
  // `rows` holds only lists being edited; everything else is shown as it is saved.
  const listOf = (groupId: string) => rows[groupId] ?? fresh(groupId)

  const withLists = d.products.filter(x => d.links.some(l => l.product_id === x.id))
  if (!withLists.length) return <p style={look.small}>Items with options, like milks or toppings, will appear here.</p>
  const set = (g: string, i: number, patch: Partial<Row>, single: boolean) => setRows(r => ({ ...r, [g]: (r[g] ?? fresh(g)).map((o, n) => (n === i ? { ...o, ...patch } : single && patch.on ? { ...o, on: false } : o)) }))
  const all = lists.flatMap(g => listOf(g.id)).map(r => ({ ...r, price: dollars(r.price) }))
  const start = p ? opensAt(p.price, all) : 0, over = p ? Math.round((start - Number(p.price)) * 100) / 100 : 0
  const on = all.filter(r => r.on && !r.gone)
  const picture = p ? foodPicture(p, lists.map(g => g.name), on.map(r => ({ id: r.id ?? r.name, name: r.name })), all.map(r => ({ id: r.id ?? r.name, name: r.name }))) : null

  const save = async (g: typeof lists[number], shared: boolean) => {
    const list = listOf(g.id)
    setBusy(g.id); setDone('')
    const res = await saveFetch('/api/cx-app/starts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      product_id: item, group_id: g.id, scope: shared ? scope[g.id] ?? 'item' : 'item',
      options: list.filter(r => r.id).map(r => ({ id: r.id, on: r.on && !r.gone, price: dollars(r.price), ...(r.gone ? { gone: true } : {}) })),
      added: list.filter(r => !r.id && !r.gone && r.name.trim()).map(r => ({ name: r.name.trim(), on: r.on, price: dollars(r.price) })),
    }) })
    if (!res.ok) { setBusy(''); return }
    // What was typed stays on screen until the saved list has been read, so the old values never flash back.
    await onSaved()
    setRows(r => { const { [g.id]: _saved, ...rest } = r; return rest })
    setBusy(''); setDone(g.name)
  }

  return <>
    <select aria-label="Item to set up" value={item} onChange={e => { setRows({}); setScope({}); setDone(''); setItem(e.target.value) }} style={{ ...look.input, marginBottom: 14 }}><option value="">Choose an item…</option>{withLists.map(x => <option key={x.id} value={x.id}>{x.name + ' · ' + money(x.price)}</option>)}</select>
    {p && <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
      {picture && <div aria-hidden style={{ width: 150, height: 150, borderRadius: 18, background: '#2D5240', overflow: 'hidden', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><LiveFood picture={picture} name={p.name} apart={false} width={150} height={150} /></div>}
      <div style={{ flex: '1 1 220px', minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{'Opens at ' + money(start)}</p>
        <p role="status" style={{ ...look.small, margin: '4px 0 0', ...(over > 0 ? { color: '#BA7517' } : {}) }}>{over > 0 ? 'That is ' + money(over) + ' more than the ' + money(p.price) + ' on your menu, because an option that is on from the start adds to it.' : 'The same as your menu price.'}</p>
      </div>
    </div>}
    {lists.map(g => {
      const list = listOf(g.id), single = oneOnly(g), others = d.links.filter(l => l.group_id === g.id && l.product_id !== item).map(l => d.products.find(x => x.id === l.product_id)?.name).filter(Boolean) as string[]
      const how = scope[g.id] ?? 'item'
      return <div key={g.id} style={{ borderTop: '1px solid var(--divider)', paddingTop: 16, marginTop: 16 }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 2px' }}>{g.name}</h3>
        <p style={{ ...look.small, margin: '0 0 8px' }}>{single ? 'Customers pick one.' : 'Customers pick up to ' + g.max + '.'}</p>
        {others.length > 0 && <div role="radiogroup" aria-label={'Who gets the change to ' + g.name} style={{ marginBottom: 8 }}>
          <p style={{ ...look.small, margin: '0 0 6px' }}>{'Also used by ' + others.slice(0, 3).join(', ') + (others.length > 3 ? ' and ' + (others.length - 3) + ' more' : '') + '.'}</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{([['item', 'Only ' + p!.name], ['all', 'All ' + (others.length + 1) + ' items']] as const).map(([k, t]) => <button key={k} role="radio" aria-checked={how === k} onClick={() => setScope(s => ({ ...s, [g.id]: k }))} style={{ ...look.btn, ...(how === k ? { borderColor: '#2D5240', boxShadow: 'inset 0 0 0 1px #2D5240' } : {}) }}>{t}</button>)}</div>
        </div>}
        <div aria-hidden style={{ display: 'flex', gap: 10, fontSize: 12, color: 'var(--text-secondary)', padding: '6px 0' }}><span style={{ flex: 1 }} /><span style={{ width: 92 }}>Extra cost</span><span style={{ width: 52, textAlign: 'center' }}>On at start</span><span style={{ width: 44 }} /></div>
        {list.map((r, i) => <div key={r.id ?? 'new' + i} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 56, borderTop: '1px solid var(--divider)', opacity: r.gone ? 0.5 : 1 }}>
          {r.id ? <span style={{ flex: 1, minWidth: 0, fontSize: 15, overflowWrap: 'anywhere', textDecoration: r.gone ? 'line-through' : 'none' }}>{r.name}</span> : <input aria-label="Name of the new option" value={r.name} maxLength={60} placeholder="Name" onChange={e => set(g.id, i, { name: e.target.value }, false)} style={{ ...look.input, flex: 1, minWidth: 0, width: 'auto' }} />}
          <span style={{ width: 92, position: 'relative', flexShrink: 0 }}><span aria-hidden style={{ position: 'absolute', left: 10, top: 12, fontSize: 15, color: 'var(--text-secondary)' }}>$</span><input aria-label={'Extra cost of ' + (r.name || 'the new option')} inputMode="decimal" disabled={r.gone} value={r.price} onChange={e => /^-?\d{0,3}(\.\d{0,2})?$/.test(e.target.value) && set(g.id, i, { price: e.target.value }, false)} onBlur={() => set(g.id, i, { price: dollars(r.price).toFixed(2) }, false)} style={{ ...look.input, paddingLeft: 22 }} /></span>
          <Switch on={r.on && !r.gone} disabled={r.gone} label={(r.name || 'The new option') + ' is on at the start'} onChange={v => set(g.id, i, { on: v }, single)} />
          <button aria-label={r.gone ? 'Keep ' + r.name : 'Take ' + (r.name || 'the new option') + ' off the list'} onClick={() => (r.id ? set(g.id, i, { gone: !r.gone }, false) : setRows(x => ({ ...x, [g.id]: list.filter((_, n) => n !== i) })))} style={{ ...look.btn, border: 'none', padding: 0, width: 44, justifyContent: 'center', flexShrink: 0 }}>{r.gone ? <Plus size={17} /> : <X size={17} />}</button>
        </div>)}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
          <button style={look.btn} onClick={() => setRows(x => ({ ...x, [g.id]: [...list, { id: null, name: '', on: false, price: '0.00' }] }))}><Plus size={15} aria-hidden /> Add an option</button>
          <button style={look.main} disabled={!!busy} onClick={() => void save(g, others.length > 0)}>{busy === g.id ? 'Saving…' : 'Save ' + g.name}</button>
        </div>
        <p role="status" style={{ minHeight: 20, margin: '8px 0 0', fontSize: 14, fontWeight: 600 }}>{done === g.name && !rows[g.id] ? 'Saved. Customers and the till use it now.' : ''}</p>
      </div>
    })}
  </>
}
