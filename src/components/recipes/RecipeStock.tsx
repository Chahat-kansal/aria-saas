'use client'
/** M123 — the parts both recipe pages share: pick a unit, pick the stock item, and the list of what has no recipe yet. */
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { RECIPE_UNITS, toStockUnits, unitKey, type StockItem } from '@/lib/inventory/recipe-units'

export type StockPick = StockItem & { id: string; name: string }
export interface Coverage { fractions_on: boolean; stock_items: StockPick[]; no_recipe: Array<{ id: string; name: string; category: string | null }>; sold_as_is: number; not_sold: Array<{ id: string; name: string }>; lines: Array<{ recipe: string; ingredient: string; why: string }> }
export const COVERAGE = '/api/pos/recipes/coverage'
export const useCoverage = () => useRead<Coverage>(COVERAGE, { what: 'your stock items' })

export function UnitSelect({ value, onChange, ...p }: { value: string; onChange: (u: string) => void; className?: string; style?: React.CSSProperties }) {
  const shown = RECIPE_UNITS.find(u => u === value || (unitKey(u) && unitKey(u) === unitKey(value))) ?? value
  return <select aria-label="Unit" value={shown} onChange={e => onChange(e.target.value)} {...p}>{!RECIPE_UNITS.includes(shown) && <option value={shown}>{shown || 'Pick a unit'}</option>}{RECIPE_UNITS.map(u => <option key={u} value={u}>{u}</option>)}</select>
}

/** Which stock item this line comes from, and what one batch takes off it. */
export function StockSelect({ items, productId, quantity, unit, onChange, ...p }: { items: StockPick[]; productId: string | null | undefined; quantity: number; unit: string; onChange: (id: string | null, name: string | null) => void; className?: string; style?: React.CSSProperties }) {
  const item = items.find(i => i.id === productId), t = item && quantity > 0 ? toStockUnits(quantity, unit, item) : null
  return (
    <div>
      <select aria-label="Comes out of stock item" value={productId ?? ''} onChange={e => onChange(e.target.value || null, items.find(i => i.id === e.target.value)?.name ?? null)} {...p}>
        <option value="">Not taken off stock</option>
        {productId && !item && <option value={productId}>The item it was linked to</option>}
        {items.map(i => <option key={i.id} value={i.id}>{i.name}{i.unit ? ` (${i.unit})` : ''}</option>)}
      </select>
      {t && <p style={{ margin: '4px 0 0', fontSize: 14, color: t.ok ? 'var(--text-secondary)' : '#b45309' }}>{t.ok ? `That is ${t.amount} ${item!.unit} of stock.` : t.why}</p>}
    </div>
  )
}

const box: React.CSSProperties = { border: '1px solid var(--divider, rgba(127,140,132,.3))', borderRadius: 12, padding: 16, marginBottom: 20, background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: 15, lineHeight: 1.5 }
const head: React.CSSProperties = { minHeight: 44, width: '100%', textAlign: 'left', background: 'none', border: 0, padding: 0, color: 'inherit', font: 'inherit', fontWeight: 600, cursor: 'pointer' }
const line: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 44, borderTop: '1px solid var(--divider, rgba(127,140,132,.3))', overflowWrap: 'anywhere' }

export function RecipeGaps({ data: d, error, onAdd }: { data: Coverage | null | undefined; error: string | null | undefined; onAdd: (item: { id: string; name: string }) => void }) {
  const [open, setOpen] = useState<'none' | 'lines' | null>(null)
  if (error) return <div role="alert" style={box}>Which items have no recipe could not be read.</div>
  if (!d) return null
  const toggle = (k: 'none' | 'lines') => setOpen(o => (o === k ? null : k))
  return (
    <section aria-label="Recipes and stock" style={box}>
      {!d.fractions_on && <p style={{ margin: '0 0 8px', color: 'var(--text-secondary)' }}>Selling an item does not take grams or millilitres off stock yet: stock is still kept in whole numbers. Recipes you link now are ready for when it does.</p>}
      <button type="button" aria-expanded={open === 'none'} onClick={() => toggle('none')} style={head}>{d.no_recipe.length === 0 ? 'Every item you make has a recipe' : `${d.no_recipe.length} ${d.no_recipe.length === 1 ? 'item has' : 'items have'} no recipe`}{d.no_recipe.length > 0 && <span style={{ fontWeight: 400, textDecoration: 'underline', marginLeft: 8 }}>{open === 'none' ? 'Hide' : 'Show'}</span>}</button>
      {open === 'none' && <>{d.no_recipe.map(i => <div key={i.id} style={line}><span>{i.name}{i.category ? <span style={{ color: 'var(--text-secondary)' }}>, {i.category}</span> : null}</span><button type="button" onClick={() => onAdd(i)} style={{ ...head, width: 'auto', textDecoration: 'underline', flexShrink: 0 }}>Add recipe</button></div>)}<p style={{ margin: '8px 0 0', color: 'var(--text-secondary)' }}>{d.sold_as_is} more {d.sold_as_is === 1 ? 'item is' : 'items are'} counted in stock and sold as they are.</p></>}
      {d.lines.length > 0 && <button type="button" aria-expanded={open === 'lines'} onClick={() => toggle('lines')} style={head}>{d.lines.length} {d.lines.length === 1 ? 'ingredient does' : 'ingredients do'} not come off stock<span style={{ fontWeight: 400, textDecoration: 'underline', marginLeft: 8 }}>{open === 'lines' ? 'Hide' : 'Show'}</span></button>}
      {open === 'lines' && d.lines.map((l, i) => <div key={i} style={line}><span><b>{l.recipe}: {l.ingredient}.</b> {l.why}</span></div>)}
    </section>
  )
}
