'use client'
import { useState, useEffect, useCallback } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import { ShopLogo } from '@/components/brand/ShopLogo'
import { AgeAsk, ageNeeded, type AgeNeeded } from '@/components/licence/AgeAsk'
import { ItemLetter } from '@/components/public/ItemPicture'

interface Product  { id: string; name: string; price: number; image_url: string | null; category_id: string | null; sold_out?: boolean; modifier_groups: Array<{ id: string; name: string; required: boolean; max_select: number; pos_modifiers: Array<{ id: string; name: string; price_adjustment: number }> }> }
interface Category { id: string; name: string }
interface CartItem { product: Product; qty: number; modifiers: Array<{ id: string; name: string; price_adjustment: number }>; unit_price: number }

const stepBtn: React.CSSProperties = { width: 48, height: 48, flexShrink: 0, borderRadius: 12, border: '1px solid #d1d5db', background: '#fff', color: '#0f1a26', fontSize: 22, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }

export default function KioskPage() {
  const { outlet_id } = useParams<{ outlet_id: string }>()
  const searchParams = useSearchParams()
  const tableId = searchParams.get('table')
  const [bizId,    setBizId]    = useState('')
  const [bizName,  setBizName]  = useState('')
  const [logo,     setLogo]     = useState<string | null>(null)
  const [cats,     setCats]     = useState<Category[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [catTab,   setCatTab]   = useState<string | null>(null)
  const [cart,     setCart]     = useState<CartItem[]>([])
  const [modal,    setModal]    = useState<Product | null>(null)
  const [selMods,  setSelMods]  = useState<Array<{ id: string; name: string; price_adjustment: number }>>([])
  const [step,     setStep]     = useState<'menu' | 'checkout' | 'done'>('menu')
  const [form,     setForm]     = useState({ customer_name: '', customer_phone: '' })
  const [ordering, setOrdering] = useState(false)
  const [orderNum, setOrderNum] = useState('')
  const [loadErr,  setLoadErr]  = useState('')
  const [orderErr, setOrderErr] = useState('')
  const [note, setNote] = useState('') // M224 — why alcohol is not listed just now

  // Loyalty scan
  interface KioskLoyaltyCustomer { id: string; name: string; points_balance: number; stamps_count: number; loyalty_tier: string | null }
  const [loyaltyCode,     setLoyaltyCode]     = useState('')
  const [loyaltyCustomer, setLoyaltyCustomer] = useState<KioskLoyaltyCustomer | null>(null)
  const [loyaltyLoading,  setLoyaltyLoading]  = useState(false)
  const [loyaltyError,    setLoyaltyError]    = useState<string | null>(null)

  async function scanLoyaltyCode(code: string) {
    const c = code.trim()
    if (!c || !bizId) return
    setLoyaltyLoading(true); setLoyaltyError(null); setLoyaltyCustomer(null)
    const res = await fetch('/api/public/kiosk/loyalty-scan', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: c, business_id: bizId }),
    }).then(r => r.json()).catch(() => ({ found: false }))
    if (!res.found) {
      setLoyaltyError(res.reason === 'not_member' ? 'Not a member at this venue.' : 'Card not recognised.')
    } else {
      setLoyaltyCustomer({ ...res, id: res.customer_id } as KioskLoyaltyCustomer) // the answer names it customer_id
    }
    setLoyaltyLoading(false)
  }

  const load = useCallback(async () => {
    // The address may carry an outlet id, a business id or a slug: the route accepts all three.
    const res = await fetch(`/api/public/business/${outlet_id}`).then(r => r.json()).catch(() => ({}))
    if (!res.business?.id) { setLoadErr('This kiosk link does not match a venue. Please ask staff to check the link.'); return }
    const menuBizId = res.business?.id ?? outlet_id
    setBizId(menuBizId)
    setBizName(res.business?.name ?? '')
    setLogo(res.business?.logo_url ?? null)
    const menuRes = await fetch(`/api/public/menu/${menuBizId}`).then(r => r.json()).catch(() => ({ error: true }))
    if (menuRes.error || !(menuRes.products ?? []).length) setLoadErr(menuRes.error ? 'The menu could not be loaded. Please ask staff, or reload this screen.' : 'There is nothing on the menu yet.')
    else setLoadErr('')
    setNote(menuRes.alcohol_note ?? '')
    setCats(menuRes.categories ?? [])
    setProducts(menuRes.products ?? [])
    if (menuRes.categories?.[0]) setCatTab(menuRes.categories[0].id)
  }, [outlet_id])

  useEffect(() => { load() }, [load])

  // A shared screen: the next person must not find the last one's name, card or half-made order. Nobody touching it
  // for two minutes, or twenty seconds after an order is placed, starts it again.
  const dirty = step !== 'menu' || cart.length > 0 || !!modal
  useEffect(() => {
    if (!dirty) return
    const reset = () => { setStep('menu'); setCart([]); setModal(null); setForm({ customer_name: '', customer_phone: '' }); setLoyaltyCustomer(null); setLoyaltyCode(''); setLoyaltyError(null); setOrderErr(''); window.scrollTo(0, 0) }
    const wait = step === 'done' ? 20_000 : 120_000
    let t = setTimeout(reset, wait)
    const again = () => { clearTimeout(t); t = setTimeout(reset, wait) }
    const on = ['pointerdown', 'keydown', 'scroll'] as const
    on.forEach(e => window.addEventListener(e, again, { passive: true }))
    return () => { clearTimeout(t); on.forEach(e => window.removeEventListener(e, again)) }
  }, [dirty, step])

  function changeQty(idx: number, by: number) {
    const next = cart.map((i, k) => k === idx ? { ...i, qty: i.qty + by } : i).filter(i => i.qty > 0)
    setCart(next)
    if (!next.length) setStep('menu')
  }

  function addToCart(p: Product) {
    if (p.sold_out) return
    if (p.modifier_groups?.length > 0) { setModal(p); setSelMods([]); return }
    setCart(c => {
      const idx = c.findIndex(i => i.product.id === p.id)
      if (idx >= 0) { const n = [...c]; n[idx] = { ...n[idx], qty: n[idx].qty + 1 }; return n }
      return [...c, { product: p, qty: 1, modifiers: [], unit_price: p.price }]
    })
  }

  function confirmMods() {
    if (!modal) return
    const modTotal = selMods.reduce((s, m) => s + m.price_adjustment, 0)
    setCart(c => [...c, { product: modal, qty: 1, modifiers: [...selMods], unit_price: modal.price + modTotal }])
    setModal(null)
  }

  // M222 — 18+ goods: asked when the shop says so. The next person at a shared screen must not find it.
  const [age, setAge] = useState<AgeNeeded | null>(null), [birth, setBirth] = useState('')
  useEffect(() => { if (step !== 'checkout') { setAge(null); setBirth('') } }, [step])
  useEffect(() => setAge(null), [cart])
  async function placeOrder() {
    if (!form.customer_name.trim() && !tableId) return
    setOrdering(true); setOrderErr('')
    const res = await fetch(`/api/public/place-order/${bizId}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_name: form.customer_name || (tableId ? 'Table ' + tableId : 'Kiosk'),
        customer_phone: form.customer_phone || null,
        table_id: tableId ?? null,
        source: 'kiosk',
        ...(age && birth ? { date_of_birth: birth } : {}),
        loyalty_customer_id: loyaltyCustomer?.id ?? null,
        items: cart.map(i => ({
          product_id: i.product.id, product_name: i.product.name,
          quantity: i.qty, unit_price: i.unit_price,
          modifiers: i.modifiers.map(m => ({ id: m.id, name: m.name })),
        })),
      }),
    }).then(r => r.json()).catch(() => ({ error: 'We lost connection before we could confirm. Your order may already have been placed — please do NOT order again. Check for a confirmation, or ask staff to look up your name.' }))   // S-ORD-CONFIRM: never invite a retry
    if (res.ok) {
      setOrderNum(res.order_number); setStep('done'); setCart([])
      setLoyaltyCustomer(null); setLoyaltyCode(''); setLoyaltyError(null)
    } else if (ageNeeded(res)) { setAge(ageNeeded(res)); setOrderErr(birth ? res.error : '') } else setOrderErr(res.error ?? 'The order was not placed. Please ask staff.') // it used to fail without a word
    setOrdering(false)
  }

  // A group the venue marked as required (size, for one) must be answered before the item is added.
  const missingChoice = modal?.modifier_groups?.find(g => g.required && !g.pos_modifiers.some(m => selMods.some(s => s.id === m.id))) ?? null

  const cartTotal = cart.reduce((s, i) => s + i.unit_price * i.qty, 0)
  const cartCount = cart.reduce((s, i) => s + i.qty, 0)
  // An item with no category was on no tab, so nobody could reach it.
  const loose     = cats.length > 0 && products.some(p => !cats.some(c => c.id === p.category_id))
  const filtered  = catTab === 'other' ? products.filter(p => !cats.some(c => c.id === p.category_id)) : catTab ? products.filter(p => p.category_id === catTab) : products

  if (step === 'done') return (
    <div style={{ minHeight: '100dvh', background: '#0f1a26', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontFamily: "'Manrope',sans-serif", color: '#e8f4f8', textAlign: 'center', padding: 32 }}>
      <div style={{ fontSize: 80, marginBottom: 20 }}>✅</div>
      <h1 style={{ fontSize: 36, fontWeight: 900, margin: '0 0 12px' }}>Order placed!</h1>
      <p style={{ fontSize: 28, fontWeight: 700, color: '#7FB897', margin: '0 0 16px' }}>{orderNum}</p>
      <p style={{ fontSize: 20, color: 'rgba(255,255,255,0.6)' }}>We&apos;ll call your name when it&apos;s ready.</p>
      <button onClick={() => { setStep('menu'); setForm({ customer_name: '', customer_phone: '' }) }} style={{ marginTop: 32, padding: '18px 40px', borderRadius: 14, border: 'none', background: '#7FB897', color: '#0f1a26', fontSize: 20, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
        New order
      </button>
    </div>
  )

  return (
    <div style={{ minHeight: '100dvh', background: '#f8f9fa', color: '#0f1a26', fontFamily: "'Manrope',system-ui,sans-serif" }}>
      {bizName && <h1 style={{ margin: 0, background: '#0f1a26', color: '#fff', padding: '18px 20px 4px', fontSize: 'clamp(20px, 3vw, 30px)', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 14 }}><ShopLogo name={bizName} on="#0f1a26" src={logo} size={48} />{bizName}</h1>}
      {/* Category bar */}
      <div style={{ position: 'sticky', top: 0, zIndex: 10, background: '#0f1a26', padding: '12px 16px', display: 'flex', gap: 8, overflowX: 'auto', scrollbarWidth: 'none' }}>
        {[...cats, ...(loose ? [{ id: 'other', name: 'More' }] : [])].map(c => (
          <button key={c.id} onClick={() => { setCatTab(c.id); if (step === 'checkout') setStep('menu') }} aria-pressed={catTab === c.id}
            style={{ minHeight: 48, padding: '10px 22px', borderRadius: 40, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 15, fontWeight: catTab === c.id ? 700 : 400, background: catTab === c.id ? '#7FB897' : 'rgba(255,255,255,0.1)', color: catTab === c.id ? '#0f1a26' : '#fff', whiteSpace: 'nowrap' }}>
            {c.name}
          </button>
        ))}
      </div>

      {note && step === 'menu' && <p style={{ margin: 0, padding: '14px 20px 0', fontSize: 17, lineHeight: 1.45 }}>{note}</p>}
      {loadErr && <p role="alert" style={{ padding: 32, textAlign: 'center', fontSize: 18, color: '#374151' }}>{loadErr}</p>}

      {step === 'menu' && (
        <div style={{ padding: 16, paddingBottom: cartCount > 0 ? 100 : 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 14 }}>
            {filtered.map(p => (
              <button key={p.id} onClick={() => addToCart(p)} disabled={p.sold_out}
                style={{ opacity: p.sold_out ? 0.5 : 1, background: '#fff', borderRadius: 16, overflow: 'hidden', border: 'none', cursor: 'pointer', textAlign: 'left', padding: 0, boxShadow: '0 2px 8px rgba(0,0,0,0.08)', fontFamily: 'inherit' }}>
                {p.image_url
                  ? <img src={p.image_url} alt={p.name} loading="lazy" style={{ width: '100%', height: 140, objectFit: 'cover', display: 'block' }} />
                  : <div style={{ width: '100%', height: 140, overflow: 'hidden' }}><ItemLetter name={p.name} size={60} /></div>}
                <div style={{ padding: '12px 14px' }}>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>{p.name}</div>
                  <div style={{ fontSize: 18, fontWeight: 800, marginTop: 4, color: '#0f1a26' }}>{p.sold_out ? 'Sold out' : 'A$' + p.price.toFixed(2)}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Modifier modal */}
      {modal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div role="dialog" aria-modal="true" aria-label={modal.name} style={{ background: '#fff', color: '#0f1a26', borderRadius: 20, maxWidth: 480, width: '100%', padding: 24, maxHeight: '80dvh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, margin: '0 0 16px' }}>
              <h2 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>{modal.name}</h2>
              {/* there was no way out of an item opened by mistake */}
              <button onClick={() => setModal(null)} aria-label="Close" style={{ width: 48, height: 48, flexShrink: 0, borderRadius: '50%', border: '1px solid #e5e7eb', background: '#fff', color: '#0f1a26', fontSize: 22, cursor: 'pointer' }}>×</button>
            </div>
            {modal.modifier_groups.map(mg => (
              <div key={mg.id} style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>{mg.name}</div>
                {mg.pos_modifiers.map(mod => {
                  const sel = selMods.some(m => m.id === mod.id)
                  return (
                    <button key={mod.id} onClick={() => setSelMods(prev => sel ? prev.filter(m => m.id !== mod.id) : mg.max_select === 1 ? [...prev.filter(m => !mg.pos_modifiers.some(pm => pm.id === m.id)), mod] : [...prev, mod])}
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', padding: '12px 16px', borderRadius: 10, border: `2px solid ${sel ? '#0f1a26' : '#e5e7eb'}`, background: sel ? '#f0f4f8' : '#fff', cursor: 'pointer', fontFamily: 'inherit', marginBottom: 6, fontSize: 16, minHeight: 52, color: '#0f1a26' }} aria-pressed={sel}>
                      {mod.name} {mod.price_adjustment !== 0 && <span style={{ color: '#4b5563' }}>+A${mod.price_adjustment.toFixed(2)}</span>}
                    </button>
                  )
                })}
              </div>
            ))}
            {missingChoice && <p style={{ fontSize: 14, color: '#92400e', margin: '0 0 10px' }}>Please choose: {missingChoice.name}</p>}
            <button onClick={confirmMods} disabled={!!missingChoice} style={{ opacity: missingChoice ? 0.5 : 1, width: '100%', padding: '16px', borderRadius: 12, border: 'none', background: '#0f1a26', color: '#fff', fontSize: 16, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
              Add to order · A${(modal.price + selMods.reduce((s, m) => s + m.price_adjustment, 0)).toFixed(2)}
            </button>
          </div>
        </div>
      )}

      {/* Cart bar */}
      {cartCount > 0 && step === 'menu' && (
        <div style={{ position: 'fixed', bottom: 0, left: 0, right: 0, padding: '12px 16px', background: '#fff', borderTop: '1px solid #e5e7eb', zIndex: 150 }}>
          <button onClick={() => setStep('checkout')} style={{ width: '100%', padding: '16px', borderRadius: 12, border: 'none', background: '#0f1a26', color: '#fff', fontSize: 16, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ background: '#7FB897', color: '#0f1a26', borderRadius: '50%', width: 28, height: 28, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900 }}>{cartCount}</span>
            <span>Checkout</span>
            <span>A${cartTotal.toFixed(2)}</span>
          </button>
        </div>
      )}

      {/* Checkout step */}
      {step === 'checkout' && (
        <div style={{ padding: 20, maxWidth: 480, margin: '0 auto' }}>
          <h2 style={{ fontSize: 24, fontWeight: 800, marginBottom: 20 }}>Your order</h2>
          {!tableId && <input value={form.customer_name} onChange={e => setForm(f => ({ ...f, customer_name: e.target.value }))} placeholder="Your name *" style={{ display: 'block', width: '100%', padding: '14px 16px', borderRadius: 10, border: '1px solid #e5e7eb', fontSize: 16, marginBottom: 10, fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box', background: '#fff', color: '#0f1a26' }} aria-label="Your name" />}
          <input value={form.customer_phone} onChange={e => setForm(f => ({ ...f, customer_phone: e.target.value }))} placeholder="Phone (optional)" type="tel" style={{ display: 'block', width: '100%', padding: '14px 16px', borderRadius: 10, border: '1px solid #e5e7eb', fontSize: 16, marginBottom: 20, fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box', background: '#fff', color: '#0f1a26' }} aria-label="Phone, optional" />

          {/* Loyalty scan */}
          <div style={{ marginBottom: 20, background: '#f8fafc', borderRadius: 12, padding: 16, border: '1px solid #e5e7eb' }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: '#374151' }}>Loyalty card (optional)</div>
            {loyaltyCustomer ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: '#0f1a26' }}>{loyaltyCustomer.name}</div>
                  <div style={{ fontSize: 13, color: '#6b7280', marginTop: 2 }}>
                    {loyaltyCustomer.points_balance} pts
                    {loyaltyCustomer.loyalty_tier ? ' · ' + loyaltyCustomer.loyalty_tier : ''}
                  </div>
                </div>
                <button onClick={() => { setLoyaltyCustomer(null); setLoyaltyCode('') }}
                  style={{ background: 'none', border: 'none', color: '#374151', cursor: 'pointer', fontSize: 22, width: 48, height: 48 }} aria-label="Take this card off">×</button>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  value={loyaltyCode}
                  onChange={e => { setLoyaltyCode(e.target.value); setLoyaltyError(null) }}
                  onKeyDown={e => { if (e.key === 'Enter' && loyaltyCode.trim()) { e.preventDefault(); scanLoyaltyCode(loyaltyCode) } }}
                  placeholder="10-digit code"
                  aria-label="Loyalty code"
                  inputMode="numeric"
                  maxLength={10}
                  style={{ flex: 1, minWidth: 0, minHeight: 48, padding: '12px 14px', borderRadius: 8, border: '1px solid #d1d5db', color: '#0f1a26', background: '#fff', fontSize: 16, fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box' }}
                />
                <button onClick={() => scanLoyaltyCode(loyaltyCode)} disabled={loyaltyLoading || !loyaltyCode.trim()}
                  style={{ padding: '12px 16px', borderRadius: 8, border: 'none', background: '#0f1a26', color: '#fff', fontFamily: 'inherit', fontWeight: 700, fontSize: 14, cursor: 'pointer', opacity: loyaltyLoading || !loyaltyCode.trim() ? 0.5 : 1 }}>
                  {loyaltyLoading ? '…' : 'Apply'}
                </button>
              </div>
            )}
            {loyaltyError && <div style={{ fontSize: 14, color: '#b42318', marginTop: 6, fontWeight: 600 }}>{loyaltyError}</div>}
          </div>

          <div style={{ marginBottom: 20 }}>
            {cart.map((i, idx) => (
              <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid #e5e7eb', fontSize: 16 }}>
                <span style={{ flex: 1, minWidth: 0 }}>{i.product.name}{i.modifiers.length > 0 && <span style={{ display: 'block', fontSize: 14, color: '#4b5563' }}>{i.modifiers.map(m => m.name).join(', ')}</span>}<span style={{ display: 'block', fontWeight: 700 }}>A${(i.unit_price * i.qty).toFixed(2)}</span></span>
                <button onClick={() => changeQty(idx, -1)} aria-label={'One less ' + i.product.name} style={stepBtn}>−</button>
                <span style={{ minWidth: 22, textAlign: 'center', fontWeight: 800 }}>{i.qty}</span>
                <button onClick={() => changeQty(idx, 1)} aria-label={'One more ' + i.product.name} style={stepBtn}>+</button>
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', fontSize: 18, fontWeight: 800 }}><span>Total</span><span>A${cartTotal.toFixed(2)}</span></div>
          </div>
          {age && <AgeAsk need={age} value={birth} onChange={v => { setBirth(v); setOrderErr('') }} delivery={false} />}
          {orderErr && <p role="alert" style={{ color: '#b42318', fontSize: 15, fontWeight: 600, margin: '0 0 14px' }}>{orderErr}</p>}
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={() => { setOrderErr(''); setStep('menu') }} style={{ flex: 1, padding: '16px', borderRadius: 12, border: '1px solid #e5e7eb', background: '#fff', color: '#0f1a26', fontSize: 16, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Back</button>
            <button onClick={placeOrder} disabled={ordering || (age !== null && !birth) || (!tableId && !form.customer_name.trim())} style={{ flex: 2, padding: '16px', borderRadius: 12, border: 'none', background: '#7FB897', color: '#0f1a26', fontSize: 16, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', opacity: ordering || (!tableId && !form.customer_name.trim()) ? 0.6 : 1 }}>{ordering ? 'Placing…' : 'Place order'}</button>
          </div>
        </div>
      )}
    </div>
  )
}