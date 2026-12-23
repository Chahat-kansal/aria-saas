'use client'
import { useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { paysFor, rewardItems, POINT_REWARD_TYPE, STAMP_REWARD_TYPE, type RewardItems } from '@/lib/loyalty/point-rewards'

/**
 * POS-1 — the rewards customers buy, and what each one takes off the bill at the till.
 * There was no screen for this: a reward could name one item only, and a full stamp card took nothing off.
 */
interface Rule { id: string; rule_type: string; is_active: boolean; threshold_value?: number | string | null; config?: Record<string, unknown> | null }
interface Named { id: string; name: string }
const NONE: RewardItems = { product_ids: [], category_ids: [] }
const field: React.CSSProperties = { minHeight: 44, padding: '8px 12px', borderRadius: 8, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(127,184,151,0.25)', color: '#fff', fontSize: 14, fontFamily: 'inherit', boxSizing: 'border-box' }
const plain: React.CSSProperties = { minHeight: 44, padding: '8px 14px', borderRadius: 8, border: '1px solid rgba(127,184,151,0.35)', background: 'none', color: '#9AD0B2', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }
const main: React.CSSProperties = { ...plain, border: 'none', background: '#7FB897', color: '#0E1812', fontWeight: 700 }

export function RewardShop() {
  const [rules, setRules] = useState<Rule[]>([])
  const [products, setProducts] = useState<Named[]>([])
  const [categories, setCategories] = useState<Named[]>([])
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  /** The rule being changed: its id, 'new' for a points reward, 'stamp' for the first stamp reward. */
  const [open, setOpen] = useState<string | null>(null)

  async function load() {
    setFailed(false)
    try {
      const [r, p] = await Promise.all([fetch('/api/loyalty/reward-rules'), fetch('/api/pos/products')])
      if (!r.ok || !p.ok) throw new Error('not ok')
      const rd = await r.json() as { rules?: Rule[] }, pd = await p.json() as { products?: Named[]; categories?: Named[] }
      setRules((rd.rules ?? []).filter(x => x.rule_type === POINT_REWARD_TYPE || x.rule_type === STAMP_REWARD_TYPE))
      setProducts(pd.products ?? []); setCategories(pd.categories ?? []); setReady(true)
    } catch { setFailed(true) }
  }
  useEffect(() => { void load() }, [])

  const say = (i: RewardItems) => {
    const names = [...i.category_ids.map(id => categories.find(c => c.id === id)?.name).filter(Boolean).map(n => 'any ' + n), ...i.product_ids.map(id => products.find(p => p.id === id)?.name).filter(Boolean)]
    const lost = i.category_ids.length + i.product_ids.length - names.length
    if (!names.length) return 'Nothing yet, so the till cannot take it off'
    return names.join(', ') + (lost > 0 ? ` (and ${lost} no longer sold)` : '')
  }

  async function save(rule: Rule | null, type: string, body: { threshold_value?: number; config: Record<string, unknown> }) {
    const res = await saveFetch(rule ? `/api/loyalty/reward-rules?id=${rule.id}` : '/api/loyalty/reward-rules', {
      method: rule ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rule ? body : { rule_type: type, ...body }),
    })
    if (!res.ok) { const d = await res.json().catch(() => ({})) as { error?: string }; return d.error ?? 'It was not saved. Try again.' }
    setOpen(null); await load(); return null
  }
  async function toggle(r: Rule) {
    const res = await saveFetch(`/api/loyalty/reward-rules?id=${r.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ is_active: !r.is_active }) })
    if (res.ok) setRules(rs => rs.map(x => x.id === r.id ? { ...x, is_active: !x.is_active } : x))
  }

  if (failed) return <div style={{ fontSize: 14, color: '#F87171' }}>Your rewards could not be loaded. <button style={plain} onClick={() => void load()}>Try again</button></div>
  if (!ready) return <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)' }}>Loading rewards…</p>
  const bought = rules.filter(r => r.rule_type === POINT_REWARD_TYPE).sort((a, b) => Number(a.threshold_value ?? 0) - Number(b.threshold_value ?? 0))
  const stamp = rules.find(r => r.rule_type === STAMP_REWARD_TYPE) ?? null
  const row = (r: Rule, title: string) => (
    <div key={r.id} style={{ padding: 14, borderBottom: '1px solid rgba(255,255,255,0.06)', opacity: r.is_active ? 1 : 0.6 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ minWidth: 0, flex: '1 1 200px' }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{title}{r.is_active ? '' : ' (paused)'}</div>
          <div style={{ fontSize: 13, color: paysFor(rewardItems(r.config)) ? 'rgba(255,255,255,0.65)' : '#F59E0B' }}>Pays for: {say(rewardItems(r.config))}</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={plain} onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? 'Close' : 'Change'}</button>
          <button style={plain} onClick={() => void toggle(r)}>{r.is_active ? 'Pause' : 'Turn on'}</button>
        </div>
      </div>
      {open === r.id && <Editor rule={r} type={r.rule_type} products={products} categories={categories} onSave={b => save(r, r.rule_type, b)} />}
    </div>
  )

  return (
    <section aria-label="Rewards customers buy">
      <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Rewards customers buy</h2>
      <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)', marginBottom: 12 }}>At the till, one of the items you pick here comes off the bill.</p>
      <div style={{ borderRadius: 12, border: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden', marginBottom: 10 }}>
        {bought.map(r => row(r, `${String((r.config ?? {}).name ?? 'Reward')}, ${Math.ceil(Number(r.threshold_value ?? 0))} points`))}
        {stamp ? row(stamp, 'Full stamp card') : (
          <div style={{ padding: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ flex: '1 1 200px' }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>Full stamp card</div>
                <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.65)' }}>Not set. If you use stamps, pick what a full card pays for.</div>
              </div>
              <button style={plain} onClick={() => setOpen(open === 'stamp' ? null : 'stamp')}>{open === 'stamp' ? 'Close' : 'Set'}</button>
            </div>
            {open === 'stamp' && <Editor rule={null} type={STAMP_REWARD_TYPE} products={products} categories={categories} onSave={b => save(null, STAMP_REWARD_TYPE, b)} />}
          </div>
        )}
      </div>
      {open === 'new'
        ? <div style={{ padding: 14, borderRadius: 12, border: '1px solid rgba(127,184,151,0.3)' }}><Editor rule={null} type={POINT_REWARD_TYPE} products={products} categories={categories} onSave={b => save(null, POINT_REWARD_TYPE, b)} onCancel={() => setOpen(null)} /></div>
        : <button style={main} onClick={() => setOpen('new')}>Add a reward</button>}
    </section>
  )
}

function Editor({ rule, type, products, categories, onSave, onCancel }: {
  rule: Rule | null; type: string; products: Named[]; categories: Named[]
  onSave: (b: { threshold_value?: number; config: Record<string, unknown> }) => Promise<string | null>; onCancel?: () => void
}) {
  const points = type === POINT_REWARD_TYPE
  const [name, setName] = useState(String((rule?.config ?? {}).name ?? ''))
  const [cost, setCost] = useState(rule?.threshold_value != null ? String(Math.ceil(Number(rule.threshold_value))) : '')
  const [items, setItems] = useState<RewardItems>(rule ? rewardItems(rule.config) : NONE)
  const [find, setFind] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const flip = (k: keyof RewardItems, id: string) => setItems(i => ({ ...i, [k]: i[k].includes(id) ? i[k].filter(x => x !== id) : [...i[k], id] }))
  const q = find.trim().toLowerCase()
  // Picked ones always show, so what is on can be taken off without searching for it.
  const shown = products.filter(p => items.product_ids.includes(p.id) || (q ? p.name.toLowerCase().includes(q) : products.length <= 12)).slice(0, 40)
  const chip = (on: boolean): React.CSSProperties => ({ ...plain, background: on ? '#2D5240' : 'rgba(255,255,255,0.04)', color: on ? '#fff' : 'rgba(255,255,255,0.75)', borderColor: on ? '#7FB897' : 'rgba(255,255,255,0.14)' })
  async function go() {
    setBusy(true); setError(null)
    // An item that is no longer sold is dropped here, so it cannot block the save.
    const live: RewardItems = { product_ids: items.product_ids.filter(id => products.some(p => p.id === id)), category_ids: items.category_ids.filter(id => categories.some(c => c.id === id)) }
    const err = await onSave({ ...(points ? { threshold_value: Number(cost) } : {}), config: { ...(points ? { name } : {}), ...live } })
    setBusy(false); if (err) setError(err)
  }
  return (
    <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
      {points && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <label style={{ flex: '2 1 180px', fontSize: 13 }}>Name<input value={name} onChange={e => setName(e.target.value)} placeholder="Free coffee" style={{ ...field, width: '100%', marginTop: 4 }} /></label>
          <label style={{ flex: '1 1 110px', fontSize: 13 }}>Points it costs<input value={cost} onChange={e => setCost(e.target.value)} type="number" inputMode="numeric" min={1} style={{ ...field, width: '100%', marginTop: 4 }} /></label>
        </div>
      )}
      {categories.length > 0 && (
        <div role="group" aria-label="Categories">
          <div style={{ fontSize: 13, marginBottom: 6 }}>Any item from</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{categories.map(c => <button key={c.id} type="button" aria-pressed={items.category_ids.includes(c.id)} style={chip(items.category_ids.includes(c.id))} onClick={() => flip('category_ids', c.id)}>{c.name}</button>)}</div>
        </div>
      )}
      <div role="group" aria-label="Items">
        <div style={{ fontSize: 13, marginBottom: 6 }}>{categories.length > 0 ? 'Or these items' : 'Any of these items'}</div>
        {products.length > 12 && <input value={find} onChange={e => setFind(e.target.value)} placeholder="Find an item" aria-label="Find an item" style={{ ...field, width: '100%', marginBottom: 8 }} />}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{shown.map(p => <button key={p.id} type="button" aria-pressed={items.product_ids.includes(p.id)} style={chip(items.product_ids.includes(p.id))} onClick={() => flip('product_ids', p.id)}>{p.name}</button>)}</div>
        {q && shown.length === 0 && <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.6)' }}>No item has that name.</p>}
      </div>
      {error && <p role="alert" style={{ fontSize: 13, color: '#F87171', margin: 0 }}>{error}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button style={{ ...main, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void go()}>{busy ? 'Saving…' : 'Save'}</button>
        {onCancel && <button style={plain} onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  )
}
