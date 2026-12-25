'use client'

import { useState, useEffect } from 'react'
import dynamic from 'next/dynamic'
import { CxTabBar } from '../CxTabBar'
import { useVenue } from '@/components/public/venue'
import { ItemLetter } from '@/components/public/ItemPicture'

const Basket = dynamic(() => import('@lucasmarkes/hairline/react').then(m => m.Basket), { ssr: false })
const BG = '#f3efe4'
const INK = '#0a0a0a'
const ACCENT = '#d9f54e'
const ACCENT_TEXT = '#2f3a06'
const INK_MUTED = '#5a6070'
const FD = "var(--font-display, 'Cormorant'), Georgia, serif"
const FB = "var(--font-body, 'Outfit'), system-ui, sans-serif"

interface CartItem {
  product_id: string
  product_name: string
  price: number
  image_url: string | null
  quantity: number
  modifiers: Array<{ id: string; name: string; price_cents: number }>
}

interface PlaceOrderResponse {
  ok?: boolean
  order_number?: string
  error?: string
}

export function CartClient({ slug, orderingEnabled = true, minOrder = 0, closedLabel = null, note = null }: {
  slug: string
  /** EXTERNAL-1 — off = the server refuses the order, so the page says so before the customer tries. */
  orderingEnabled?: boolean
  minOrder?: number
  closedLabel?: string | null
  note?: string | null
}) {
  const { words } = useVenue()
  const [items, setItems] = useState<CartItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [orderError, setOrderError] = useState<string | null>(null)

  useEffect(() => {
    try {
      const raw = localStorage.getItem('aria_cart_items_' + slug)
      if (raw) setItems(JSON.parse(raw) as CartItem[])
    } catch { /* ok */ }
    setLoaded(true)
  }, [slug])

  const persist = (next: CartItem[]) => {
    try {
      localStorage.setItem('aria_cart_items_' + slug, JSON.stringify(next))
      localStorage.setItem('aria_cart_' + slug, String(next.reduce((s, i) => s + i.quantity, 0)))
    } catch { /* ok */ }
  }

  const adjustQty = (idx: number, delta: number) => {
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

  const placeOrder = async () => {
    setOrderError(null)
    setPlacing(true)
    try {
      const res = await fetch('/api/public/place-order/' + slug, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // customer_name + customer_phone omitted — server derives from cx_session cookie
          items: items.map(i => ({
            product_id: i.product_id,
            product_name: i.product_name,
            quantity: i.quantity,
            // What this page showed. Never used to charge: the server refuses if it would have to charge MORE.
            unit_price: lineTotal({ ...i, quantity: 1 }),
            modifiers: (i.modifiers ?? []).map(m => ({ id: m.id, name: m.name })),
          })),
          fulfillment_type: 'pickup',
          source: 'online',
        }),
      })
      if (res.status === 401) {
        // No valid session — send to onboarding (same behaviour as the old phone guard)
        window.location.replace('/' + slug + '/onboarding?next=' + encodeURIComponent('/' + slug + '/cart'))
        return
      }
      const data = await res.json() as PlaceOrderResponse
      if (!data.ok) {
        setOrderError(data.error ?? 'Order failed. Please try again.')
        setPlacing(false)
        return
      }
      try {
        localStorage.removeItem('aria_cart_items_' + slug)
        localStorage.setItem('aria_cart_' + slug, '0')
      } catch { /* ok */ }
      window.location.href = '/menu/' + slug + '/order/' + (data.order_number ?? '')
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
      <div style={{ minHeight: '100dvh', background: BG, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FB, color: INK_MUTED }}>
        Loading…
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
          <p style={{ fontFamily: FB, fontSize: 15, color: INK_MUTED, margin: '0 0 28px' }}>
            Nothing here yet.
          </p>
          <a
            href={'/' + slug + '/menu'}
            style={{
              display: 'inline-block',
              background: ACCENT, color: ACCENT_TEXT,
              borderRadius: 14, padding: '14px 28px',
              fontFamily: FB, fontSize: 15, fontWeight: 700, textDecoration: 'none',
            }}
          >
            {words.browse}
          </a>
        </div>
        <CxTabBar slug={slug} active="cart" />
      </div>
    )
  }

  return (
    <div style={{ minHeight: '100dvh', background: BG, fontFamily: FB, color: INK, maxWidth: '28rem', margin: '0 auto', paddingBottom: 'calc(80px + env(safe-area-inset-bottom) + 24px)' }}>
      <style>{'*, *::before, *::after { box-sizing: border-box }'}</style>

      {/* ── Header ── */}
      <div style={{ padding: '52px 20px 16px' }}>
        <h1 style={{ fontFamily: FD, fontStyle: 'italic', fontSize: 38, margin: '0 0 4px', color: INK, fontWeight: 400, lineHeight: 1.1 }}>
          Your cart
        </h1>
        <p style={{ fontFamily: FB, fontSize: 13, color: INK_MUTED, margin: 0 }}>
          {totalQty + ' item' + (totalQty !== 1 ? 's' : '')}
        </p>
      </div>

      {/* ── Line items ── */}
      <div style={{ padding: '0 16px' }}>
        {items.map((item, idx) => {
          const modsLabel = (item.modifiers ?? []).map(m => m.name).join(', ')
          return (
            <div
              key={item.product_id + String(idx)}
              style={{
                display: 'flex', gap: 12, alignItems: 'center',
                background: 'rgba(255,255,255,0.65)',
                backdropFilter: 'blur(12px)',
                WebkitBackdropFilter: 'blur(12px)',
                borderRadius: 18,
                border: '1px solid rgba(0,0,0,0.05)',
                boxShadow: '0 2px 12px rgba(0,0,0,0.05)',
                padding: '14px',
                marginBottom: 10,
              }}
            >
              {/* Thumbnail */}
              <div style={{
                width: 56, height: 56, borderRadius: 10, flexShrink: 0, overflow: 'hidden',
                background: item.image_url
                  ? ('url(' + item.image_url + ') center/cover no-repeat #e8e4dc')
                  : '#e8e4dc',
              }}>{!item.image_url && <ItemLetter name={item.product_name} size={28} />}</div>

              {/* Name + mods + stepper */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontFamily: FB, fontSize: 14, fontWeight: 700, color: INK, margin: '0 0 2px', lineHeight: 1.2 }}>
                  {item.product_name}
                </p>
                {modsLabel && (
                  <p style={{
                    fontFamily: FB, fontSize: 13, color: '#4b5563', margin: '0 0 6px', lineHeight: 1.35,
                  }}>
                    {modsLabel}
                  </p>
                )}
                {/* Qty stepper */}
                <div style={{ display: 'inline-flex', alignItems: 'center', background: 'rgba(0,0,0,0.06)', borderRadius: 8, padding: '0 2px' }}>
                  <button
                    onClick={() => adjustQty(idx, -1)}
                    aria-label={(item.quantity === 1 ? 'Remove ' : 'One less ') + item.product_name}
                    style={{ width: 44, height: 44, border: 'none', background: 'none', fontFamily: FB, fontSize: 16, fontWeight: 700, color: INK, cursor: 'pointer' }}
                  >
                    {'−'}
                  </button>
                  <span style={{ fontFamily: FB, fontSize: 13, fontWeight: 700, color: INK, minWidth: 18, textAlign: 'center' }}>
                    {item.quantity}
                  </span>
                  <button
                    onClick={() => adjustQty(idx, 1)}
                    aria-label={'One more ' + item.product_name}
                    style={{ width: 44, height: 44, border: 'none', background: 'none', fontFamily: FB, fontSize: 16, fontWeight: 700, color: INK, cursor: 'pointer' }}
                  >
                    {'+'}
                  </button>
                </div>
              </div>

              {/* Line total */}
              <span style={{ fontFamily: FD, fontStyle: 'italic', fontSize: 17, fontWeight: 700, color: INK, flexShrink: 0 }}>
                {'$' + (Number(lineTotal(item)) || 0).toFixed(2)}
              </span>
            </div>
          )
        })}
      </div>

      {/* ── Totals + checkout ── */}
      <div style={{ padding: '12px 20px 0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <span style={{ fontFamily: FB, fontSize: 15, color: INK_MUTED }}>Subtotal</span>
          <span style={{ fontFamily: FD, fontStyle: 'italic', fontSize: 24, fontWeight: 700, color: INK }}>
            {'$' + (Number(subtotal) || 0).toFixed(2)}
          </span>
        </div>
        <p style={{ fontFamily: FB, fontSize: 12, color: INK_MUTED, margin: '0 0 20px' }}>
          Pay at pickup · Order confirmed once placed
        </p>

        {!orderingEnabled && <p style={{ fontFamily: FB, fontSize: 14, color: INK, margin: '0 0 14px' }}>Online ordering is off right now. Please order at the counter.</p>}
        {orderingEnabled && subtotal < minOrder && <p style={{ fontFamily: FB, fontSize: 13, color: '#92400e', margin: '0 0 14px' }}>{'The minimum order is $' + minOrder.toFixed(2) + '. Add $' + (minOrder - subtotal).toFixed(2) + ' more.'}</p>}
        {orderingEnabled && closedLabel && <p style={{ fontFamily: FB, fontSize: 13, color: '#92400e', margin: '0 0 14px' }}>{closedLabel + '. The venue will see your order when it opens.'}</p>}
        {orderingEnabled && note && <p style={{ fontFamily: FB, fontSize: 13, color: INK, margin: '0 0 14px' }}>{note}</p>}

        {orderError && (
          <div style={{ background: 'rgba(220,38,38,0.08)', borderRadius: 10, padding: '10px 14px', marginBottom: 14 }}>
            <p style={{ fontFamily: FB, fontSize: 13, color: '#dc2626', margin: 0 }}>{orderError}</p>
          </div>
        )}

        <button
          onClick={() => void placeOrder()}
          disabled={placing || !orderingEnabled || subtotal < minOrder}
          style={{
            width: '100%', height: 52, borderRadius: 14,
            background: placing || !orderingEnabled || subtotal < minOrder ? 'rgba(0,0,0,0.12)' : ACCENT,
            color: placing || !orderingEnabled || subtotal < minOrder ? '#4b5563' : ACCENT_TEXT,
            border: 'none',
            fontFamily: FB, fontSize: 16, fontWeight: 700,
            cursor: placing ? 'default' : 'pointer',
            boxShadow: placing ? 'none' : '0 0 28px rgba(217,245,78,0.45)',
          }}
        >
          {placing
            ? 'Placing order…'
            : ('Place order · $' + (Number(subtotal) || 0).toFixed(2))}
        </button>

        <a
          href={'/' + slug + '/menu'}
          style={{
            display: 'block', textAlign: 'center', marginTop: 6, padding: '13px 0',
            fontFamily: FB, fontSize: 14, color: '#4b5563', textDecoration: 'none',
          }}
        >
          ← Continue browsing
        </a>
      </div>

      <CxTabBar slug={slug} active="cart" />
    </div>
  )
}