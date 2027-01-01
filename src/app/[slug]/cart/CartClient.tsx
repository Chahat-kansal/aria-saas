'use client'
/** ONE-MENU — the one cart: pickup or delivery, pay at the shop, by card or by PayID, and a note. */
import { useState, useEffect } from 'react'
import dynamic from 'next/dynamic'
import { CxTabBar } from '../CxTabBar'
import { useVenue } from '@/components/public/venue'
import { ItemLetter } from '@/components/public/ItemPicture'
import { AgeAsk, ageNeeded, type AgeNeeded } from '@/components/licence/AgeAsk'
import { StripePaymentModal } from '@/components/order/StripePaymentModal'
import type { PublicOrdering } from '@/lib/ordering/public-ordering'
import { CX } from '@/components/cx/tokens'
import '@/components/cx/cx.css'

const Basket = dynamic(() => import('@lucasmarkes/hairline/react').then(m => m.Basket), { ssr: false })
const { cream: BG, ink: INK, lime: ACCENT, muted: MUTED, white: WHITE, danger: DANGER, photo: PHOTO, display: FD, body: FB } = CX
const AMBER = '#8a4b17'
const money = (n: number) => '$' + (Number(n) || 0).toFixed(2)
const field = { width: '100%', minHeight: 50, borderRadius: 14, border: '1.5px solid rgba(10,10,10,0.16)', background: WHITE, padding: '12px 14px', fontFamily: FB, fontSize: 16, fontWeight: 400, color: INK } as const
const label = { display: 'grid', gap: 6, fontSize: 14, fontWeight: 600 } as const
const big = { width: '100%', minHeight: 54, borderRadius: 27, border: 'none', fontFamily: FB, fontSize: 16, fontWeight: 700, cursor: 'pointer' } as const

interface CartItem {
  product_id: string
  product_name: string
  price: number
  image_url: string | null
  quantity: number
  modifiers: Array<{ id: string; name: string; price_cents: number }>
  note?: string
}

interface PlaceOrderResponse {
  ok?: boolean
  order_number?: string
  error?: string
  total?: number
  stripe_client_secret?: string
  stripe_publishable_key?: string
  stripe_account?: string
  /** The card option was still on this page, and the shop is not set up for it: the order is placed, to be paid at the shop. */
  pay_at_shop?: boolean
}
interface Form { how: 'pickup' | 'delivery'; address: string; note: string; name: string; pay: 'pay_on_pickup' | 'pay_online' | 'pay_payid' }
interface Due { clientSecret: string; publishableKey: string; account?: string; orderNumber: string; total: number; basket: string }

/** One of a few answers; the whole row is the button. */
function Choice({ on, title, sub, onClick }: { on: boolean; title: string; sub?: string; onClick: () => void }) {
  return (
    <button type="button" className="cx-focus" role="radio" aria-checked={on} onClick={onClick} style={{ width: '100%', minHeight: 56, display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left', padding: '10px 14px', borderRadius: 16, border: '1.5px solid ' + (on ? INK : 'rgba(10,10,10,0.12)'), background: WHITE, fontFamily: FB, color: INK, cursor: 'pointer' }}>
      <span aria-hidden style={{ width: 22, height: 22, borderRadius: 11, flexShrink: 0, border: on ? '6px solid ' + INK : '1.5px solid rgba(10,10,10,0.35)', background: on ? ACCENT : WHITE }} />
      <span style={{ minWidth: 0 }}><span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>{title}</span>{sub && <span style={{ display: 'block', fontSize: 13, color: MUTED, lineHeight: 1.35 }}>{sub}</span>}</span>
    </button>
  )
}

export function CartClient({ slug, orderingEnabled = true, minOrder = 0, closedLabel = null, note = null, venue = null, askName = false }: {
  slug: string
  /** EXTERNAL-1 — off = the server refuses the order, so the page says so before the customer tries. */
  orderingEnabled?: boolean
  minOrder?: number
  closedLabel?: string | null
  note?: string | null
  /** What the shop offers: delivery and its fee, PayID, points. */
  venue?: PublicOrdering | null
  /** Signed in with no name on file: the counter needs one to call out. */
  askName?: boolean
}) {
  const { words } = useVenue()
  // MS-MONEY (M93d) — card payment only where the shop's own Stripe is connected; otherwise the order is paid at the shop.
  const cardPay = venue?.cardPay === true
  const [items, setItems] = useState<CartItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [orderError, setOrderError] = useState<string | null>(null)
  const [form, setForm] = useState<Form>({ how: venue && !venue.pickup && venue.delivery ? 'delivery' : 'pickup', address: '', note: '', name: '', pay: 'pay_on_pickup' })
  const set = (patch: Partial<Form>) => { setOrderError(null); setForm(f => ({ ...f, ...patch })) }
  // Placed and not paid yet: pressing again opens the same payment, it never makes a second order.
  const [due, setDue] = useState<Due | null>(null)
  const [paying, setPaying] = useState(false)
  // M222 — 18+ goods: asked when the shop says so. Kept in this page only, and not with what is saved for coming back from sign-in.
  const [age, setAge] = useState<AgeNeeded | null>(null), [birth, setBirth] = useState('')
  const [atShop, setAtShop] = useState<{ orderNumber: string; total: number } | null>(null)
  const [byPayId, setByPayId] = useState<{ orderNumber: string; total: number } | null>(null)

  useEffect(() => {
    try {
      const raw = localStorage.getItem('aria_cart_items_' + slug)
      if (raw) setItems(JSON.parse(raw) as CartItem[])
      // Back from signing in: what was typed is still here.
      const typed = sessionStorage.getItem('aria_checkout_' + slug)
      if (typed) { sessionStorage.removeItem('aria_checkout_' + slug); setForm(f => { const was = { ...f, ...(JSON.parse(typed) as Partial<Form>) }; return was.pay === 'pay_online' && !cardPay ? { ...was, pay: 'pay_on_pickup' as const } : was }) }
    } catch { /* ok */ }
    setLoaded(true)
  }, [slug, cardPay])

  const persist = (next: CartItem[]) => {
    try {
      localStorage.setItem('aria_cart_items_' + slug, JSON.stringify(next))
      localStorage.setItem('aria_cart_' + slug, String(next.reduce((s, i) => s + i.quantity, 0)))
    } catch { /* ok */ }
  }

  const adjustQty = (idx: number, delta: number) => {
    setAge(null)
    setItems(prev => {
      const next = [...prev]
      const newQty = next[idx].quantity + delta
      if (newQty <= 0) {
        next.splice(idx, 1)
      } else {
        next[idx] = { ...next[idx], quantity: Math.min(20, newQty) }
      }
      persist(next)
      return next
    })
  }

  const lineTotal = (item: CartItem) => {
    const modsCents = (item.modifiers ?? []).reduce((s, m) => s + (m.price_cents ?? 0), 0)
    return ((Number(item.price) || 0) + modsCents / 100) * item.quantity
  }

  const subtotal = items.reduce((s, item) => s + lineTotal(item), 0)
  const totalQty = items.reduce((s, i) => s + i.quantity, 0)
  const deliveryFee = form.how === 'delivery' ? venue?.deliveryFee ?? 0 : 0
  const total = subtotal + deliveryFee
  // The till's own sum: whole points, rounded down. 0 = no points programme, say nothing.
  const points = Math.floor((venue?.pointsPerDollar ?? 0) * subtotal)
  const basket = JSON.stringify([items, form])
  const unpaid = due && due.basket === basket ? due : null

  const clearCart = () => { try { localStorage.removeItem('aria_cart_items_' + slug); localStorage.setItem('aria_cart_' + slug, '0') } catch { /* ok */ } }
  const follow = (orderNumber: string) => { window.location.href = '/menu/' + slug + '/order/' + encodeURIComponent(orderNumber) }

  const placeOrder = async () => {
    if (unpaid) { setPaying(true); return }
    setOrderError(null)
    if (askName && form.name.trim().length < 2) { setOrderError('Please add a name for the order.'); return }
    if (form.how === 'delivery' && form.address.trim().length < 5) { setOrderError('Please add the address to deliver to.'); return }
    let menuKey: string | null = null
    try { menuKey = sessionStorage.getItem('aria_menu_' + slug) } catch { /* private window */ }
    setPlacing(true)
    try {
      const res = await fetch('/api/public/place-order/' + slug, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // The phone comes from the sign-in, never from here; a name is sent only when none is on file.
          customer_name: askName ? form.name.trim() : undefined,
          items: items.map(i => ({
            product_id: i.product_id,
            product_name: i.product_name,
            quantity: i.quantity,
            // What this page showed. Never used to charge: the server refuses if it would have to charge MORE.
            unit_price: lineTotal({ ...i, quantity: 1 }),
            modifiers: (i.modifiers ?? []).map(m => ({ id: m.id, name: m.name })),
            ...(i.note ? { note: i.note } : {}),
          })),
          fulfillment_type: form.how,
          delivery_address: form.how === 'delivery' ? form.address.trim() : undefined,
          special_instructions: form.note.trim() || undefined,
          payment_method: form.pay,
          menu_key: menuKey ?? undefined,
          source: 'online',
          ...(age && birth ? { date_of_birth: birth } : {}),
        }),
      })
      if (res.status === 401) {
        // No valid session — send to onboarding (same behaviour as the old phone guard)
        try { sessionStorage.setItem('aria_checkout_' + slug, JSON.stringify(form)) } catch { /* private window */ }
        window.location.replace('/' + slug + '/onboarding?next=' + encodeURIComponent('/' + slug + '/cart'))
        return
      }
      const data = await res.json() as PlaceOrderResponse
      if (!data.ok) {
        const need = ageNeeded(data)
        if (need) { setAge(need); setOrderError(birth ? data.error ?? null : null); setPlacing(false); return }
        setOrderError(data.error ?? 'Order failed. Please try again.')
        setPlacing(false)
        return
      }
      const orderNumber = data.order_number ?? '', charged = Number(data.total ?? total)
      try { sessionStorage.setItem('aria_last_order:' + slug, orderNumber) } catch { /* private window */ }
      if (data.stripe_client_secret) {
        // The cart stays until it is paid, so closing the payment does not lose the order.
        setDue({ clientSecret: data.stripe_client_secret, publishableKey: data.stripe_publishable_key ?? '', account: data.stripe_account, orderNumber, total: charged, basket })
        setPaying(true); setPlacing(false)
        return
      }
      clearCart()
      if (data.pay_at_shop) { setAtShop({ orderNumber, total: charged }); setPlacing(false); return }
      if (form.pay === 'pay_payid' && venue?.payId) { setByPayId({ orderNumber, total: charged }); setPlacing(false); return }
      follow(orderNumber)
    } catch {
        // S-ORD-CONFIRM (sibling sweep) — a dropped response is not a failed order. Same bug as
        // MenuClient: the row may exist and the card may be charged, so "try again" is the one
        // instruction that can double-charge.
      setOrderError('We lost connection before we could confirm. Your order may already have been placed — please do NOT order again. Check for a confirmation, or ask staff to look up your name.')
      setPlacing(false)
    }
  }

  if (!loaded) {
    return (
      <div style={{ minHeight: '100dvh', background: BG, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FB, color: MUTED }}>
        Loading…
      </div>
    )
  }

  if (atShop) return (
    <div style={{ minHeight: '100dvh', background: BG, fontFamily: FB, color: INK, maxWidth: '28rem', margin: '0 auto', padding: '64px 20px 120px' }}>
      <h1 style={{ fontFamily: FD, fontStyle: 'italic', fontWeight: 500, fontSize: 40, lineHeight: 1, margin: '0 0 8px' }}>Order placed</h1>
      <p style={{ fontSize: 16, lineHeight: 1.5, margin: '0 0 18px' }}><b>{form.how === 'delivery' ? 'Pay when it arrives' : 'Pay at the shop'}:</b> {money(atShop.total)}. Nothing was taken from your card.</p>
      <button className="cx-focus" onClick={() => follow(atShop.orderNumber)} style={{ ...big, background: INK, color: WHITE }}>Follow your order</button>
      <CxTabBar slug={slug} active="cart" />
    </div>
  )

  if (byPayId && venue?.payId) {
    const rows: Array<[string, string]> = [['PayID', venue.payId.id], ...(venue.payId.name ? [['Name', venue.payId.name] as [string, string]] : []), ['Amount', money(byPayId.total)], ['Reference', byPayId.orderNumber]]
    return (
      <div style={{ minHeight: '100dvh', background: BG, fontFamily: FB, color: INK, maxWidth: '28rem', margin: '0 auto', padding: '64px 20px 120px' }}>
        <h1 style={{ fontFamily: FD, fontStyle: 'italic', fontWeight: 500, fontSize: 40, lineHeight: 1, margin: '0 0 8px' }}>Order placed</h1>
        <p style={{ fontSize: 15, lineHeight: 1.5, margin: '0 0 18px' }}>Send the payment with these details. Staff confirm it when it arrives.</p>
        <dl style={{ background: WHITE, borderRadius: 20, padding: '6px 18px', margin: '0 0 18px' }}>
          {rows.map(([k, v]) => <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '12px 0', fontSize: 15 }}><dt style={{ color: MUTED }}>{k}</dt><dd style={{ margin: 0, fontWeight: 600, textAlign: 'right', overflowWrap: 'anywhere' }}>{v}</dd></div>)}
        </dl>
        <button className="cx-focus" onClick={() => follow(byPayId.orderNumber)} style={{ ...big, background: INK, color: WHITE }}>Follow your order</button>
        <CxTabBar slug={slug} active="cart" />
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div style={{ minHeight: '100dvh', background: BG, fontFamily: FB, color: INK, maxWidth: '28rem', margin: '0 auto' }}>
        <style>{'*, *::before, *::after { box-sizing: border-box }'}</style>
        <div style={{ paddingTop: 80, paddingLeft: 24, paddingRight: 24, textAlign: 'center' }}>
          {/* A line figure that tilts when touched (Hairline); drawn after the page, so it never slows it. */}
          <div aria-hidden style={{ width: 210, margin: '0 auto 12px' }}><Basket theme="light" intensity={0.7} /></div>
          <h1 style={{ fontFamily: FD, fontStyle: 'italic', fontSize: 36, color: INK, margin: '0 0 10px', fontWeight: 400 }}>
            Your cart
          </h1>
          <p style={{ fontFamily: FB, fontSize: 15, color: MUTED, margin: '0 0 28px' }}>
            Nothing here yet.
          </p>
          <a className="cx-focus" href={'/' + slug + '/menu'} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 50, background: ACCENT, color: INK, borderRadius: 25, padding: '0 26px', fontFamily: FB, fontSize: 15, fontWeight: 700, textDecoration: 'none' }}>
            {words.browse}
          </a>
        </div>
        <CxTabBar slug={slug} active="cart" />
      </div>
    )
  }

  const stuck = (age !== null && !birth) || placing || !orderingEnabled || subtotal < minOrder
  return (
    <div style={{ minHeight: '100dvh', background: BG, fontFamily: FB, color: INK, maxWidth: '28rem', margin: '0 auto', paddingBottom: 'calc(80px + env(safe-area-inset-bottom) + 24px)' }}>
      <style>{'*, *::before, *::after { box-sizing: border-box }'}</style>

      <div style={{ padding: '52px 20px 16px' }}>
        <h1 style={{ fontFamily: FD, fontStyle: 'italic', fontSize: 42, margin: '0 0 4px', color: INK, fontWeight: 500, lineHeight: 1 }}>
          Your cart
        </h1>
        <p style={{ fontFamily: FB, fontSize: 14, color: MUTED, margin: 0 }}>
          {totalQty + ' item' + (totalQty !== 1 ? 's' : '')}
        </p>
      </div>

      {/* ── Line items ── */}
      <div style={{ padding: '0 16px' }}>
        {items.map((item, idx) => {
          const modsLabel = (item.modifiers ?? []).map(m => m.name).join(', ')
          return (
            <div key={item.product_id + String(idx)} style={{ display: 'flex', gap: 12, alignItems: 'center', background: WHITE, borderRadius: 20, padding: 14, marginBottom: 10 }}>
              <div style={{ width: 64, height: 64, borderRadius: 14, flexShrink: 0, overflow: 'hidden', background: item.image_url ? 'url(' + item.image_url + ') center/contain no-repeat ' + BG : PHOTO }}>
                {!item.image_url && <ItemLetter name={item.product_name} size={28} />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontSize: 15, fontWeight: 600, margin: '0 0 2px', lineHeight: 1.25 }}>{item.product_name}</p>
                {modsLabel && <p style={{ fontSize: 13, color: MUTED, margin: '0 0 4px', lineHeight: 1.35 }}>{modsLabel}</p>}
                {item.note && <p style={{ fontSize: 13, color: INK, margin: '0 0 4px', lineHeight: 1.35 }}>{'“' + item.note + '”'}</p>}
                <div style={{ display: 'inline-flex', alignItems: 'center', background: BG, borderRadius: 12 }}>
                  <button className="cx-focus" onClick={() => adjustQty(idx, -1)} aria-label={(item.quantity === 1 ? 'Remove ' : 'One less ') + item.product_name} style={{ width: 44, height: 44, border: 'none', background: 'none', fontFamily: FB, fontSize: 18, fontWeight: 600, color: INK, cursor: 'pointer' }}>{'−'}</button>
                  <span style={{ fontSize: 15, fontWeight: 600, minWidth: 18, textAlign: 'center' }}>{item.quantity}</span>
                  <button className="cx-focus" onClick={() => adjustQty(idx, 1)} aria-label={'One more ' + item.product_name} style={{ width: 44, height: 44, border: 'none', background: 'none', fontFamily: FB, fontSize: 18, fontWeight: 600, color: INK, cursor: 'pointer' }}>{'+'}</button>
                </div>
              </div>
              <span style={{ fontSize: 16, fontWeight: 600, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{money(lineTotal(item))}</span>
            </div>
          )
        })}
      </div>

      {orderingEnabled && (
        <div style={{ padding: '14px 16px 0', display: 'grid', gap: 18 }}>
          {venue?.delivery && venue.pickup && (
            <div role="radiogroup" aria-label="How you get it" style={{ display: 'grid', gap: 8 }}>
              <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>How you get it</h2>
              <Choice on={form.how === 'pickup'} title="Pick up" onClick={() => set({ how: 'pickup' })} />
              <Choice on={form.how === 'delivery'} title="Delivery" sub={venue.deliveryFee > 0 ? money(venue.deliveryFee) + ' to deliver' : 'No delivery fee'} onClick={() => set({ how: 'delivery' })} />
            </div>
          )}
          {form.how === 'delivery' && <label style={label}>Address<input className="cx-focus" style={field} value={form.address} onChange={e => set({ address: e.target.value })} autoComplete="street-address" maxLength={200} /></label>}
          {askName && <label style={label}>Name for the order<input className="cx-focus" style={field} value={form.name} onChange={e => set({ name: e.target.value })} autoComplete="name" maxLength={80} /></label>}
          <label style={label}>{words.orderNoteHint}<textarea className="cx-focus" style={{ ...field, minHeight: 72, resize: 'vertical' }} value={form.note} onChange={e => set({ note: e.target.value })} maxLength={300} /></label>
          <div role="radiogroup" aria-label="How you pay" style={{ display: 'grid', gap: 8 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>How you pay</h2>
            <Choice on={form.pay === 'pay_on_pickup'} title={form.how === 'delivery' ? 'Pay when it arrives' : cardPay ? 'Pay at pickup' : 'Pay at the shop'} onClick={() => set({ pay: 'pay_on_pickup' })} />
            {cardPay && <Choice on={form.pay === 'pay_online'} title="Pay now by card" sub="Your card details go straight to Stripe" onClick={() => set({ pay: 'pay_online' })} />}
            {venue?.payId && <Choice on={form.pay === 'pay_payid'} title="PayID or bank transfer" sub="We show the details after you order" onClick={() => set({ pay: 'pay_payid' })} />}
          </div>
        </div>
      )}

      {/* ── Totals + checkout ── */}
      <div style={{ padding: '20px 20px 0' }}>
        {deliveryFee > 0 && <>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, color: MUTED, marginBottom: 6 }}><span>Items</span><span>{money(subtotal)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, color: MUTED, marginBottom: 6 }}><span>Delivery</span><span>{money(deliveryFee)}</span></div>
        </>}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>Total</span>
          <span style={{ fontFamily: FD, fontStyle: 'italic', fontSize: 30, fontWeight: 600 }}>{money(total)}</span>
        </div>
        <p style={{ fontSize: 13, color: MUTED, margin: '0 0 18px' }}>{points > 0 ? 'Earns ' + points + ' points.' : 'Your order is confirmed once placed.'}</p>

        {!orderingEnabled && <p style={{ fontSize: 14, margin: '0 0 14px' }}>Online ordering is off right now. Please order at the counter.</p>}
        {orderingEnabled && subtotal < minOrder && <p style={{ fontSize: 14, color: AMBER, margin: '0 0 14px' }}>{'The minimum order is ' + money(minOrder) + '. Add ' + money(minOrder - subtotal) + ' more.'}</p>}
        {orderingEnabled && closedLabel && <p style={{ fontSize: 14, color: AMBER, margin: '0 0 14px' }}>{closedLabel + '. The venue will see your order when it opens.'}</p>}
        {orderingEnabled && note && <p style={{ fontSize: 14, margin: '0 0 14px' }}>{note}</p>}
        {unpaid && !paying && <p role="status" style={{ fontSize: 14, color: AMBER, margin: '0 0 14px', lineHeight: 1.45 }}>{'Order ' + unpaid.orderNumber + ' is saved but not paid yet. Press the button to pay for it.'}</p>}
        {age && <AgeAsk need={age} value={birth} onChange={v => { setBirth(v); setOrderError(null) }} delivery={form.how === 'delivery'} />}
        {orderError && <p role="alert" style={{ fontSize: 14, color: DANGER, margin: '0 0 14px', lineHeight: 1.45 }}>{orderError}</p>}

        <button className="cx-focus" onClick={() => void placeOrder()} disabled={stuck} style={{ ...big, background: stuck ? 'rgba(10,10,10,0.12)' : ACCENT, color: stuck ? MUTED : INK, cursor: stuck ? 'default' : 'pointer' }}>
          {placing ? 'Placing order…' : unpaid ? 'Pay ' + money(unpaid.total) + ' now' : form.pay === 'pay_online' ? 'Continue to pay ' + money(total) : 'Place order, ' + money(total)}
        </button>
        <a href={'/' + slug + '/menu'} style={{ display: 'block', textAlign: 'center', marginTop: 6, padding: '13px 0', fontSize: 15, color: INK, textDecoration: 'none' }}>
          Add something else
        </a>
      </div>

      {paying && unpaid && (
        <StripePaymentModal clientSecret={unpaid.clientSecret} publishableKey={unpaid.publishableKey} account={unpaid.account} orderNumber={unpaid.orderNumber} total={unpaid.total}
          onClose={() => setPaying(false)} onSuccess={() => { clearCart(); follow(unpaid.orderNumber) }} />
      )}
      <CxTabBar slug={slug} active="cart" />
    </div>
  )
}
