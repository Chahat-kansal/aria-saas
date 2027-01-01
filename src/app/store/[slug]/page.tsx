'use client'
import { useEffect, useState, useMemo, useRef } from 'react'
import { useParams } from 'next/navigation'
import { AgeAsk, ageNeeded, type AgeNeeded } from '@/components/licence/AgeAsk'
import { ItemLetter } from '@/components/public/ItemPicture'
import { useBackCloses } from '@/components/public/useBackCloses'
import { basketKey, basketLines } from '@/lib/ordering/store-basket'
import type { MenuModifierGroup } from '@/lib/ordering/modifier-groups'

// WIRE-6 — public storefront. Reads canonical pos_online_settings (by slug) + pos_products menu,
// themed; pickup/delivery per settings; min-order enforced; checkout → /api/public/place-order.
interface Product { id: string; name: string; price: number; category: string | null; image_url: string | null; sold_out?: boolean; options?: MenuModifierGroup[] }
interface Store { logo_url?: string | null; food?: boolean; business_slug: string; description: string | null; opening: string | null; /** M224 — why alcohol is not listed just now. */ alcohol_note?: string | null; business_id: string; store_name: string; slug: string; accept_orders: boolean; delivery_enabled: boolean; pickup_enabled: boolean; min_order_amount: number; delivery_fee: number; prep_time_minutes: number | null; theme: string | null }

const money = (n: number) => '$' + n.toFixed(2)

export default function StorefrontPage() {
  // BUGFIX-BOOK-USE-HOOK: Next 14 passes params as a plain object — use(params) threw. useParams() is correct.
  const slug = (useParams()?.slug as string) ?? ''
  const [store, setStore] = useState<Store | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  /** The page could not be read (no signal, a server fault). It used to say the store was closed. */
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const [open, setOpen] = useState(false)
  // M222 — 18+ goods: asked when the shop says so. Kept in this page only.
  const [age, setAge] = useState<AgeNeeded | null>(null), [birth, setBirth] = useState('')
  const [find, setFind] = useState('')
  useBackCloses(open, () => setOpen(false))
  /** The product whose size, milk or extras are being chosen. This page used to take the order without asking. */
  const [choosing, setChoosing] = useState<Product | null>(null), [picks, setPicks] = useState<Record<string, string[]>>({})
  useBackCloses(!!choosing, () => setChoosing(null))
  const missing = choosing?.options?.find(g => g.required && !picks[g.id]?.length)
  const add = (p: Product) => { if (p.options?.length) { setPicks({}); setChoosing(p) } else setQty(p.id, 1) }
  const [cart, setCart] = useState<Record<string, number>>({})
  useEffect(() => setAge(null), [cart])
  const [fulfillment, setFulfillment] = useState<'pickup' | 'delivery'>('pickup')
  const [form, setForm] = useState({ customer_name: '', customer_phone: '', customer_email: '', notes: '', delivery_address: '' })
  const [placing, setPlacing] = useState(false)
  const [placed, setPlaced] = useState<{ order_number: string; total: number } | null>(null)
  const [err, setErr] = useState('')
  const [needsSignIn, setNeedsSignIn] = useState(false)
  // EXTERNAL-1 — an order needs the 6-digit phone check. The cart has to survive going there and back.
  const CART_KEY = 'aria_store_cart:' + slug
  const [restored, setRestored] = useState(false)
  /** Pickup or delivery, as chosen before the phone check. It came back as pickup, with the address thrown away. */
  const chosen = useRef<'pickup' | 'delivery' | null>(null)
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(CART_KEY) ?? 'null') as { cart?: Record<string, number>; form?: typeof form; fulfillment?: 'pickup' | 'delivery' } | null
      if (saved?.cart) setCart(saved.cart)
      if (saved?.form) setForm(f => ({ ...f, ...saved.form }))
      if (saved?.fulfillment) chosen.current = saved.fulfillment
    } catch { /* private mode */ }
    setRestored(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [CART_KEY])
  useEffect(() => {
    if (!restored) return
    try { sessionStorage.setItem(CART_KEY, JSON.stringify({ cart, form, fulfillment })) } catch { /* private mode */ }
  }, [restored, cart, form, fulfillment, CART_KEY])

  useEffect(() => {
    if (!slug) return
    setLoading(true); setFailed(false)
    fetch(`/api/public/store/${slug}`).then(async r => ({ status: r.status, d: await r.json() })).then(({ status, d }) => {
      if (status === 404) { setNotFound(true); return }
      if (d.error || !d.store) { setFailed(true); return }
      setStore(d.store); setProducts(d.products ?? [])
      setFulfillment(chosen.current && d.store[chosen.current + '_enabled'] ? chosen.current : d.store.pickup_enabled ? 'pickup' : 'delivery')
    }).catch(() => setFailed(true)).finally(() => setLoading(false))
  }, [slug, tries])

  const theme = store?.theme || '#2D5240'
  const cats = useMemo(() => { const m: Record<string, Product[]> = {}; const q = find.trim().toLowerCase(); for (const p of products) { if (q && !p.name.toLowerCase().includes(q)) continue; const c = p.category || 'More'; (m[c] ??= []).push(p) } return m }, [products, find])
  const itemsArr = useMemo(() => basketLines(cart, products), [cart, products])
  const subtotal = itemsArr.reduce((s, i) => s + i.quantity * i.unit_price, 0)
  const deliveryFee = fulfillment === 'delivery' ? Number(store?.delivery_fee ?? 0) : 0
  const total = subtotal + deliveryFee
  const minOrder = Number(store?.min_order_amount ?? 0)
  const belowMin = subtotal > 0 && subtotal < minOrder

  function setQty(id: string, delta: number) { setCart(c => { const n = { ...c }; n[id] = Math.max(0, (n[id] ?? 0) + delta); if (n[id] === 0) delete n[id]; return n }) }

  async function checkout() {
    setErr('')
    if (!form.customer_name.trim()) { setErr('Please enter your name.'); return }
    if (itemsArr.length === 0) { setErr('Your cart is empty.'); return }
    if (belowMin) { setErr(`Minimum order is ${money(minOrder)}.`); return }
    if (fulfillment === 'delivery' && !form.delivery_address.trim()) { setErr('Please enter a delivery address.'); return }
    setPlacing(true)
    try {
      const r = await fetch(`/api/public/place-order/${store!.business_id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customer_name: form.customer_name, customer_phone: form.customer_phone || undefined, customer_email: form.customer_email || undefined, items: itemsArr.map(({ key: _key, ...i }) => i), notes: form.notes || undefined, ...(age && birth ? { date_of_birth: birth } : {}), fulfillment_type: fulfillment, delivery_address: fulfillment === 'delivery' ? form.delivery_address.trim() : undefined, source: 'storefront' }),
      })
      const d = await r.json()
      if (r.status === 401) { setNeedsSignIn(true); return }
      const need = ageNeeded(d)
      if (need) { setAge(need); setErr(birth ? d.error : ''); return }
      if (!r.ok) throw new Error(d.error ?? 'Order failed')
      try { sessionStorage.removeItem(CART_KEY) } catch { /* private mode */ }
      setCart({})
      setOpen(false)
      setPlaced({ order_number: d.order_number, total: d.total })
    } catch (e) {
      // S-ORD-CONFIRM (sibling sweep) — a network throw here is indistinguishable from a
      // rejected order, and the order may already exist. Never surface a bare retry prompt.
      const m = (e as Error).message
      setErr(m && m !== 'Failed to fetch' ? m : 'We lost connection before we could confirm. Your order may already have been placed — please do NOT order again. Check for a confirmation, or ask staff to look up your name.')
    } finally { setPlacing(false) }
  }

  const count = itemsArr.reduce((s, i) => s + i.quantity, 0)

  if (loading) return <Centered>Loading store…</Centered>
  if (failed) return <Centered><span><span style={{ display: 'block', marginBottom: 14 }}>The store could not be loaded just now.</span><button onClick={() => setTries(n => n + 1)} style={{ minHeight: 48, padding: '0 26px', borderRadius: 11, border: 'none', background: '#2D5240', color: '#fff', fontWeight: 700, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit' }}>Try again</button></span></Centered>
  if (notFound || !store) return <Centered>This store isn’t open. The link may have changed, please ask the business for a new one.</Centered>

  if (placed) return (
    <div style={{ minHeight: '100vh', color: '#1a1a1a', background: '#f6f5f1', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ background: '#fff', borderRadius: 18, padding: 36, maxWidth: 420, textAlign: 'center', boxShadow: '0 10px 40px rgba(0,0,0,.12)' }}>
        <div style={{ fontSize: 44 }}>✅</div>
        <h1 style={{ fontFamily: 'var(--font-display, Georgia), serif', fontStyle: 'italic', fontSize: 28, color: theme, margin: '8px 0' }}>Order placed!</h1>
        <p style={{ color: '#555', fontSize: 14 }}>Order <b>{placed.order_number}</b> · {money(placed.total)}</p>
        <p style={{ color: '#555', fontSize: 14, marginTop: 8, lineHeight: 1.5 }}>{store.opening ? `${store.store_name} is closed at the moment and will see your order when it opens.` : `${store.store_name} will confirm shortly${store.prep_time_minutes ? `. It usually takes about ${store.prep_time_minutes} minutes` : ''}.`} You pay when you {fulfillment === 'delivery' ? 'receive it' : 'pick it up'}.</p>
        <a href={`/menu/${store.business_slug}/order/${encodeURIComponent(placed.order_number)}`} style={{ display: 'inline-block', marginTop: 18, padding: '13px 22px', borderRadius: 11, background: theme, color: '#fff', fontWeight: 700, fontSize: 15, textDecoration: 'none' }}>Track your order</a>
      </div>
    </div>
  )

  return (
    <div style={{ minHeight: '100vh', background: '#f6f5f1', color: '#1d2a24', fontFamily: 'var(--font-body, Outfit), system-ui, sans-serif', paddingBottom: 120 }}>
      <header style={{ background: theme, color: '#fff', padding: '28px 20px' }}>
        <div style={{ maxWidth: 760, margin: '0 auto' }}>
          {store.logo_url && <img src={store.logo_url} alt="" style={{ width: 56, height: 56, borderRadius: 14, objectFit: 'cover', marginBottom: 12, display: 'block', background: '#fff' }} />}
          <h1 style={{ fontFamily: 'var(--font-display, Georgia), serif', fontStyle: 'italic', fontSize: 34, fontWeight: 600, margin: 0 }}>{store.store_name}</h1>
          <p style={{ opacity: .92, fontSize: 14, marginTop: 4 }}>{store.accept_orders ? 'Order online' : 'Not taking online orders right now'}{store.accept_orders && store.prep_time_minutes ? ` · ready in about ${store.prep_time_minutes} min` : ''}</p>
          {store.description && <p style={{ opacity: .9, fontSize: 14, margin: '10px 0 0', lineHeight: 1.45 }}>{store.description}</p>}
          {store.opening && <p style={{ fontSize: 13, fontWeight: 700, margin: '10px 0 0' }}>{store.opening}</p>}
          {store.alcohol_note && <p style={{ fontSize: 15, margin: '10px 0 0', lineHeight: 1.45 }}>{store.alcohol_note}</p>}
        </div>
      </header>

      <div style={{ maxWidth: 760, margin: '0 auto', padding: '18px 16px' }}>
        {/* fulfillment toggle */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          {store.pickup_enabled && <Toggle active={fulfillment === 'pickup'} onClick={() => setFulfillment('pickup')} theme={theme}>Pickup</Toggle>}
          {store.delivery_enabled && <Toggle active={fulfillment === 'delivery'} onClick={() => setFulfillment('delivery')} theme={theme}>Delivery {store.delivery_fee > 0 ? `(+${money(store.delivery_fee)})` : ''}</Toggle>}
        </div>

        {products.length > 8 && <input type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Find a product…" aria-label="Find a product" style={{ ...inp, width: '100%', boxSizing: 'border-box', marginBottom: 18, background: '#fff', color: '#1d2a24' }} />}
        {products.length === 0 && <p style={{ textAlign: 'center', padding: '48px 12px', fontSize: 15, lineHeight: 1.5 }}>There is nothing to order here yet. Please check back soon.</p>}
        {products.length > 0 && Object.keys(cats).length === 0 && <p style={{ textAlign: 'center', padding: '40px 12px', fontSize: 15 }}>Nothing matches &ldquo;{find}&rdquo;.</p>}

        {Object.entries(cats).map(([cat, items]) => (
          <section key={cat} style={{ marginBottom: 22 }}>
            <h2 style={{ fontFamily: 'var(--font-display, Georgia), serif', fontStyle: 'italic', fontSize: 22, color: theme, margin: '0 0 10px' }}>{cat}</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {items.map(p => (
                <div key={p.id} style={{ background: '#fff', borderRadius: 12, padding: 12, display: 'flex', alignItems: 'center', gap: 12, boxShadow: '0 1px 3px rgba(0,0,0,.05)', opacity: p.sold_out ? 0.55 : 1 }}>
                  {/* The owner's photos were fetched and never shown. */}
                  <div style={{ width: 64, height: 64, borderRadius: 10, overflow: 'hidden', flexShrink: 0 }}>
                    {p.image_url ? <img src={p.image_url} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /> : <ItemLetter name={p.name} size={34} />}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 15, lineHeight: 1.3 }}>{p.name}</div>
                    <div style={{ fontSize: 15, color: theme, fontWeight: 700, marginTop: 2 }}>{money(Number(p.price))}</div>
                  </div>
                  {p.options?.length && !p.sold_out ? (
                    <button onClick={() => add(p)} aria-label={'Choose options for ' + p.name} disabled={!store.accept_orders} style={{ padding: '7px 16px', minHeight: 44, borderRadius: 9, border: 'none', background: theme, color: '#fff', fontWeight: 700, fontSize: 14, cursor: store.accept_orders ? 'pointer' : 'not-allowed', opacity: store.accept_orders ? 1 : .5, fontFamily: 'inherit' }}>{(n => n ? `Add (${n})` : 'Add')(itemsArr.reduce((t, i) => t + (i.product_id === p.id ? i.quantity : 0), 0))}</button>
                  ) : p.sold_out && !cart[p.id] ? (
                    <span style={{ fontWeight: 700, fontSize: 13 }}>Sold out</span>
                  ) : cart[p.id] ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Round label={'One less ' + p.name} onClick={() => setQty(p.id, -1)} theme={theme}>−</Round>
                      <span style={{ minWidth: 18, textAlign: 'center', fontWeight: 700 }}>{cart[p.id]}</span>
                      <Round label={'One more ' + p.name} onClick={() => setQty(p.id, 1)} theme={theme}>+</Round>
                    </div>
                  ) : (
                    <button onClick={() => setQty(p.id, 1)} aria-label={'Add ' + p.name} disabled={!store.accept_orders} style={{ padding: '7px 16px', minHeight: 44, borderRadius: 9, border: 'none', background: theme, color: '#fff', fontWeight: 700, fontSize: 14, cursor: store.accept_orders ? 'pointer' : 'not-allowed', opacity: store.accept_orders ? 1 : .5, fontFamily: 'inherit' }}>Add</button>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* EXTERNAL-LINKS — one line until the customer is ready. The name, phone and address boxes used to open on the
          first tap of Add and covered half a phone, so there was hardly any shop left to choose from. */}
      {count > 0 && store.accept_orders && !open && (
        <div style={{ position: 'fixed', bottom: 0, left: 0, right: 0, padding: '12px 16px calc(12px + env(safe-area-inset-bottom))', background: 'linear-gradient(to top, #f6f5f1 60%, rgba(246,245,241,0))' }}>
          <button onClick={() => setOpen(true)} style={{ width: '100%', maxWidth: 760, margin: '0 auto', minHeight: 54, borderRadius: 14, border: 'none', background: theme, color: '#fff', fontWeight: 700, fontSize: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px', cursor: 'pointer', fontFamily: 'inherit', boxShadow: '0 10px 28px rgba(0,0,0,.22)' }}>
            <span>View order · {count} {count === 1 ? 'item' : 'items'}</span><span>{money(total)}</span>
          </button>
        </div>
      )}
      {choosing && (
        <div onClick={() => setChoosing(null)} style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,.4)', display: 'flex', alignItems: 'flex-end' }}>
          <div role="dialog" aria-modal="true" aria-label={choosing.name} onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 560, maxHeight: '92dvh', overflowY: 'auto', margin: '0 auto', background: '#fff', color: '#1d2a24', borderRadius: '20px 20px 0 0', padding: '18px 18px calc(20px + env(safe-area-inset-bottom))', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
              <h2 style={{ fontFamily: 'var(--font-display, Georgia), serif', fontStyle: 'italic', fontSize: 26, color: theme, margin: 0 }}>{choosing.name}</h2>
              <button onClick={() => setChoosing(null)} aria-label="Close" style={{ width: 44, height: 44, flexShrink: 0, borderRadius: '50%', border: '1px solid #d8ddd8', background: '#fff', color: '#1d2a24', fontSize: 20, cursor: 'pointer' }}>×</button>
            </div>
            {(choosing.options ?? []).map(g => (
              <div key={g.id} role="group" aria-label={g.name} style={{ marginBottom: 16 }}>
                <p style={{ fontSize: 15, fontWeight: 700, margin: '0 0 8px' }}>{g.name}{g.required ? '' : ' (optional)'}</p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {g.pos_modifiers.map(m => <Toggle key={m.id} active={!!picks[g.id]?.includes(m.id)} theme={theme} onClick={() => setPicks(c => {
                    const now = c[g.id] ?? []
                    if (now.includes(m.id)) return { ...c, [g.id]: now.filter(x => x !== m.id) }
                    return { ...c, [g.id]: g.max_select === 1 ? [m.id] : g.max_select > 0 && now.length >= g.max_select ? now : [...now, m.id] }
                  })}>{m.name}{m.price_adjustment > 0 ? ` +${money(m.price_adjustment)}` : ''}</Toggle>)}
                </div>
              </div>
            ))}
            <button disabled={!!missing} onClick={() => { setQty(basketKey(choosing.id, Object.values(picks).flat()), 1); setChoosing(null) }} style={{ width: '100%', minHeight: 54, borderRadius: 12, border: 'none', background: theme, color: '#fff', fontWeight: 700, fontSize: 16, cursor: missing ? 'not-allowed' : 'pointer', opacity: missing ? .6 : 1, fontFamily: 'inherit' }}>
              {missing ? `Choose ${missing.name.toLowerCase()}` : `Add · ${money(basketLines({ [basketKey(choosing.id, Object.values(picks).flat())]: 1 }, products)[0]?.unit_price ?? 0)}`}
            </button>
          </div>
        </div>
      )}
      {open && (
        <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,.4)', display: 'flex', alignItems: 'flex-end' }}>
          <div role="dialog" aria-modal="true" aria-label="Your order" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 560, maxHeight: '92dvh', overflowY: 'auto', margin: '0 auto', background: '#fff', color: '#1d2a24', borderRadius: '20px 20px 0 0', padding: '18px 18px calc(20px + env(safe-area-inset-bottom))', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <h2 style={{ fontFamily: 'var(--font-display, Georgia), serif', fontStyle: 'italic', fontSize: 26, color: theme, margin: 0 }}>Your order</h2>
              <button onClick={() => setOpen(false)} aria-label="Close" style={{ width: 44, height: 44, borderRadius: '50%', border: '1px solid #d8ddd8', background: '#fff', color: '#1d2a24', fontSize: 20, cursor: 'pointer' }}>×</button>
            </div>
            {itemsArr.map(i => (
              <div key={i.key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid #eceeea' }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 15, lineHeight: 1.3 }}>{i.product_name}{i.modifiers.length > 0 && <span style={{ display: 'block', fontSize: 14, color: '#4b5a52' }}>{i.modifiers.map(m => m.name).join(', ')}</span>}<span style={{ display: 'block', fontSize: 14, color: '#4b5a52' }}>{money(i.unit_price * i.quantity)}</span></span>
                <Round label={'One less ' + i.product_name} onClick={() => setQty(i.key, -1)} theme={theme}>−</Round>
                <span style={{ minWidth: 20, textAlign: 'center', fontWeight: 700 }}>{i.quantity}</span>
                <Round label={'One more ' + i.product_name} onClick={() => setQty(i.key, 1)} theme={theme}>+</Round>
              </div>
            ))}
            {count === 0 && <p style={{ fontSize: 15, margin: '18px 0' }}>Your order is empty.</p>}
            <div style={{ display: 'flex', gap: 8, margin: '16px 0 12px' }}>
              {store.pickup_enabled && <Toggle active={fulfillment === 'pickup'} onClick={() => setFulfillment('pickup')} theme={theme}>Pickup</Toggle>}
              {store.delivery_enabled && <Toggle active={fulfillment === 'delivery'} onClick={() => setFulfillment('delivery')} theme={theme}>Delivery {store.delivery_fee > 0 ? `(+${money(store.delivery_fee)})` : ''}</Toggle>}
            </div>
            <div style={{ display: 'grid', gap: 10, marginBottom: 14 }}>
              <Field label="Your name"><input autoComplete="name" value={form.customer_name} onChange={e => setForm(f => ({ ...f, customer_name: e.target.value }))} style={wide} /></Field>
              <Field label="Mobile"><input type="tel" autoComplete="tel" value={form.customer_phone} onChange={e => setForm(f => ({ ...f, customer_phone: e.target.value }))} style={wide} /></Field>
              {fulfillment === 'delivery' && <Field label="Delivery address"><input autoComplete="street-address" value={form.delivery_address} onChange={e => setForm(f => ({ ...f, delivery_address: e.target.value }))} style={wide} /></Field>}
              <Field label="Note (optional)"><input value={form.notes} maxLength={300} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} style={wide} /></Field>
            </div>
            {deliveryFee > 0 && <p style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, margin: '0 0 6px' }}><span>Delivery</span><span>{money(deliveryFee)}</span></p>}
            <p style={{ display: 'flex', justifyContent: 'space-between', fontSize: 17, fontWeight: 700, margin: '0 0 4px' }}><span>Total</span><span>{money(total)}</span></p>
            <p style={{ fontSize: 13, color: '#4b5a52', margin: '0 0 12px' }}>{`You pay when you ${fulfillment === 'delivery' ? 'receive it' : 'pick it up'}.`}</p>
            {store.opening && <p style={{ color: '#8a4b06', fontSize: 14, margin: '0 0 12px' }}>{store.opening}. The shop will see your order when it opens.</p>}
            {age && <AgeAsk need={age} value={birth} onChange={v => { setBirth(v); setErr('') }} delivery={fulfillment === 'delivery'} />}
            {err && <p role="alert" style={{ color: '#b3261e', fontSize: 14, margin: '0 0 12px', lineHeight: 1.45 }}>{err}</p>}
            {belowMin && <p style={{ color: '#8a4b06', fontSize: 14, margin: '0 0 12px' }}>Add {money(minOrder - subtotal)} more to reach the {money(minOrder)} minimum.</p>}
            {needsSignIn && (
              <a href={`/${store.business_slug}/onboarding?next=${encodeURIComponent('/store/' + slug)}`} style={{ display: 'block', padding: 14, borderRadius: 11, border: `1.5px solid ${theme}`, color: theme, fontWeight: 700, fontSize: 15, textAlign: 'center', textDecoration: 'none', marginBottom: 10 }}>
                Confirm your mobile to order. Your order is saved.
              </a>
            )}
            <button onClick={checkout} disabled={placing || belowMin || count === 0 || (age !== null && !birth)} style={{ width: '100%', minHeight: 54, borderRadius: 12, border: 'none', background: theme, color: '#fff', fontWeight: 700, fontSize: 16, cursor: placing || belowMin || count === 0 ? 'not-allowed' : 'pointer', opacity: placing || belowMin || count === 0 ? .6 : 1, fontFamily: 'inherit' }}>
              {placing ? 'Placing…' : `Place ${fulfillment} order · ${money(total)}`}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

const inp: React.CSSProperties = { flex: 1, minWidth: 120, padding: '9px 11px', borderRadius: 9, border: '1px solid #d8ddd8', fontSize: 16, fontFamily: 'inherit' }
const wide: React.CSSProperties = { ...inp, width: '100%', boxSizing: 'border-box', minHeight: 48, background: '#fff', color: '#1d2a24' }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#3f4f47' }}><span style={{ display: 'block', marginBottom: 4 }}>{label}</span>{children}</label> }
function Centered({ children }: { children: React.ReactNode }) { return <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 24, lineHeight: 1.5, background: '#f6f5f1', color: '#3f4f47', fontFamily: 'system-ui' }}>{children}</div> }
function Toggle({ active, onClick, theme, children }: { active: boolean; onClick: () => void; theme: string; children: React.ReactNode }) {
  return <button onClick={onClick} style={{ minHeight: 44, padding: '8px 18px', borderRadius: 99, border: `1.5px solid ${active ? theme : '#d8ddd8'}`, background: active ? theme : '#fff', color: active ? '#fff' : '#3f4f47', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>{children}</button>
}
function Round({ onClick, theme, label, children }: { label: string; onClick: () => void; theme: string; children: React.ReactNode }) {
  return <button onClick={onClick} aria-label={label} style={{ width: 44, flexShrink: 0, height: 44, borderRadius: '50%', border: `1.5px solid ${theme}`, background: '#fff', color: theme, fontWeight: 700, fontSize: 16, cursor: 'pointer', lineHeight: 1 }}>{children}</button>
}
