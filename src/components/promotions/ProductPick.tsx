'use client'
// FIX-NINE-1 — choose a product or a category by name. The promotion and price forms used to ask for a product's
// database id, or let a "category"/"product" promotion be saved with nothing chosen (which discounts the whole cart).
import { useEffect, useId, useState } from 'react'
import { loadJson } from '@/lib/ui/load-json'
import { matches, type Pickable } from '@/lib/ui/pick-matches'

/** The shop's products and categories, read once per form. */
export function usePickables(on = true): { products: Pickable[]; categories: Pickable[] } {
  const [lists, setLists] = useState<{ products: Pickable[]; categories: Pickable[] }>({ products: [], categories: [] })
  useEffect(() => {
    if (!on) return
    loadJson<{ products?: Pickable[]; categories?: Pickable[] }>('/api/pos/products', { what: 'your products' })
      .then(d => setLists({ products: d.products ?? [], categories: d.categories ?? [] })).catch(() => { /* loadJson has told the owner */ })
  }, [on])
  return lists
}

export function ProductPick({ list, value, onPick, style, placeholder = 'Type a name', label }: {
  list: Pickable[]; value: string | null | undefined; onPick: (id: string) => void
  style?: React.CSSProperties; placeholder?: string; label: string
}) {
  const [typed, setTyped] = useState<string | null>(null), [open, setOpen] = useState(false), box = useId()
  const chosen = list.find(p => p.id === value), found = matches(list, typed ?? '')
  const pick = (p: Pickable) => { onPick(p.id); setTyped(null); setOpen(false) }
  return (
    <div style={{ position: 'relative' }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); setTyped(null) } }}>
      <input role="combobox" aria-label={label} aria-expanded={open} aria-controls={box} autoComplete="off" style={style} placeholder={placeholder}
        value={typed ?? chosen?.name ?? ''} onFocus={() => setOpen(true)}
        onChange={e => { setTyped(e.target.value); setOpen(true); if (value) onPick('') }}
        onKeyDown={e => { if (e.key === 'Escape') setOpen(false); if (e.key === 'Enter' && open && found[0]) { e.preventDefault(); pick(found[0]) } }} />
      {open && (
        <div id={box} role="listbox" style={{ position: 'absolute', zIndex: 20, top: '100%', left: 0, minWidth: '100%', width: 'max-content', maxWidth: 300, marginTop: 4, padding: 4, borderRadius: 8, background: 'var(--bg-elevated, #1a2420)', border: '1px solid rgba(127,184,151,0.35)', boxShadow: '0 8px 24px rgba(0,0,0,0.25)', maxHeight: 280, overflowY: 'auto' }}>
          {found.length === 0 ? <p style={{ margin: 0, padding: '8px 10px', fontSize: 12, color: 'var(--text-secondary, rgba(255,255,255,0.7))' }}>Nothing with that name</p>
            : found.map(p => (
              <button key={p.id} type="button" role="option" aria-selected={p.id === value} onClick={() => pick(p)}
                style={{ display: 'flex', justifyContent: 'space-between', gap: 12, width: '100%', minHeight: 40, padding: '6px 10px', border: 'none', borderRadius: 6, background: p.id === value ? 'rgba(127,184,151,0.2)' : 'transparent', color: 'var(--text-primary, #e8ede7)', fontSize: 12, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
                <span>{p.name}</span>{p.price != null && <span style={{ color: 'var(--text-secondary, rgba(255,255,255,0.65))' }}>${(Number(p.price) || 0).toFixed(2)}</span>}
              </button>
            ))}
        </div>
      )}
    </div>
  )
}

/** Several products by name, each shown as a chip that removes it. */
export function ProductMultiPick({ list, ids, onChange, style, label, placeholder }: { list: Pickable[]; ids: string[]; onChange: (ids: string[]) => void; style?: React.CSSProperties; label: string; placeholder?: string }) {
  return (
    <div>
      <ProductPick label={label} placeholder={placeholder} style={style} list={list.filter(p => !ids.includes(p.id))} value={null} onPick={id => { if (id) onChange([...ids, id]) }} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: ids.length ? 8 : 0 }}>
        {ids.map(id => (
          <button key={id} type="button" aria-label={`Remove ${list.find(p => p.id === id)?.name ?? 'item'}`} onClick={() => onChange(ids.filter(x => x !== id))}
            style={{ minHeight: 36, padding: '5px 12px', borderRadius: 8, border: '1px solid var(--divider)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
            {list.find(p => p.id === id)?.name ?? 'Item'} ×
          </button>
        ))}
      </div>
    </div>
  )
}
