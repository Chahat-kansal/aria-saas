'use client'

import { isSoldOut } from '@/lib/products/availability'
import { Check, Layers, Image as ImageIcon, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { LiveCup } from '@/components/cx/LiveCup'
import { CutOut, LiveFood } from '@/components/cx/LiveFood'
import { drinkLook, sceneColour } from '@/lib/cx/drink-look'
import { foodKind, foodPicture, optionPicture } from '@/lib/cx/food-picture'
import { CxTabBar } from '../../CxTabBar'
import { useVenue } from '@/components/public/venue'
import { CX } from '@/components/cx/tokens'
import '@/components/cx/cx.css'
import { ItemLetter } from '@/components/public/ItemPicture'

const { cream: BG, ink: INK, lime: ACCENT, onLime: ACCENT_TEXT, muted: INK_MUTED, body: FB, display: FD, white: WHITE, danger: DANGER, photo: PHOTO } = CX

type Product = {
  id: string
  name: string
  description: string | null
  price: number
  image_url: string | null
  category: string | null
  is_active: boolean | null
  tags: unknown
  allergens: unknown
  status?: string | null
}

export type ModOption = {
  id: string
  name: string
  price_cents: number
  is_default: boolean | null
  out?: boolean
}

export type ModGroup = {
  id: string
  name: string
  required: boolean
  min: number
  max: number
  selection_type: string
  options: ModOption[]
}

interface CartItem {
  product_id: string
  product_name: string
  price: number
  image_url: string | null
  quantity: number
  modifiers: Array<{ id: string; name: string; price_cents: number }>
  note?: string
}

function TagChip({ label, green = false }: { label: string; green?: boolean }) {
  return (
    <span style={{
      display: 'inline-block', padding: '4px 12px', borderRadius: 999,
      background: green ? 'rgba(217,245,78,0.25)' : 'rgba(0,0,0,0.06)',
      color: green ? ACCENT_TEXT : INK_MUTED,
      fontFamily: FB, fontSize: 12, marginRight: 6, marginBottom: 6,
    }}>
      {label}
    </span>
  )
}

const SCENES: Record<string, string> = { burger: '#7a2f1a', toastie: '#7d4a16', wrap: '#5b4a1f', bowl: '#5a2a52', salad: '#2d5240', breakfast: '#8a4b17' }
const money = (cents: number) => (cents < 0 ? '−$' : '+$') + (Math.abs(cents) / 100).toFixed(2)

/** On or off, with the thumb that says which. The whole row is the button; this only shows its state. */
function Switch({ on }: { on: boolean }) {
  return (
    <span aria-hidden style={{ width: 46, height: 28, borderRadius: 14, flexShrink: 0, background: on ? INK : 'rgba(10,10,10,0.16)', position: 'relative', transition: 'background 180ms' }}>
      <span style={{ position: 'absolute', top: 3, left: 3, width: 22, height: 22, borderRadius: 11, background: on ? ACCENT : WHITE, transform: on ? 'translateX(18px)' : 'none', transition: 'transform 200ms cubic-bezier(0.22,1,0.36,1), background 180ms', boxShadow: '0 1px 3px rgba(0,0,0,0.25)' }} />
    </span>
  )
}

export function ItemDetailClient({ slug, product, modifierGroups, notes = {}, stock = null }: {
  slug: string
  product: Product
  modifierGroups: ModGroup[]
  notes?: Record<string, string>
  /** One sentence, or nothing for an item the shop does not count. */
  stock?: string | null
}) {
  const { words, name: shop } = useVenue()
  const [qty, setQty] = useState(1)
  const [selectedMods, setSelectedMods] = useState<Record<string, string[]>>(() => {
    const defaults: Record<string, string[]> = {}
    for (const g of modifierGroups) {
      const defs = g.options.filter(o => o.is_default && !o.out).map(o => o.id)
      if (defs.length > 0) defaults[g.id] = defs
    }
    return defaults
  })
  const [ask, setAsk] = useState('')
  const [added, setAdded] = useState(false)
  const [bag, setBag] = useState(0)
  const [fly, setFly] = useState(0)
  const [apart, setApart] = useState(false)
  const [photo, setPhoto] = useState(false)
  const [wide, setWide] = useState(390)
  const stage = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const measure = () => setWide(stage.current?.clientWidth || 390)
    measure(); window.addEventListener('resize', measure)
    try { setBag(Number(localStorage.getItem('aria_cart_' + slug)) || 0) } catch { /* private window */ }
    return () => window.removeEventListener('resize', measure)
  }, [slug])
  const [away, setAway] = useState(false)
  useEffect(() => {
    const el = stage.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const o = new IntersectionObserver(([e]) => setAway(!!e && !e.isIntersecting), { rootMargin: '-122px 0px 0px 0px' })
    o.observe(el); return () => o.disconnect()
  }, [])
  const [saved, setSaved] = useState(false)
  const [validationError, setValidationError] = useState<string | null>(null)
  const problem = useRef<HTMLDivElement>(null)
  // It was written above the options, off the screen, so the button looked dead.
  useEffect(() => { if (validationError) problem.current?.scrollIntoView({ block: 'center' }) }, [validationError])

  // ── Parse dietary / allergen tags ──────────────────────────────────────────
  const dietaryTags: string[] = (() => {
    if (!product.tags) return []
    if (Array.isArray(product.tags)) return product.tags as string[]
    return []
  })()

  const allergens: string[] = (() => {
    if (!product.allergens) return []
    if (Array.isArray(product.allergens)) return product.allergens as string[]
    if (typeof product.allergens === 'object') {
      return Object.keys(product.allergens as Record<string, unknown>).filter(
        k => (product.allergens as Record<string, boolean>)[k]
      )
    }
    return []
  })()

  // ── Modifier selection ─────────────────────────────────────────────────────
  const toggleMod = (group: ModGroup, modId: string) => {
    setValidationError(null)
    setAdded(false)
    if (group.options.find(o => o.id === modId)?.out) return
    const isSingle = group.selection_type !== 'multi' && group.selection_type !== 'multi_quantity' && group.max <= 1
    setSelectedMods(prev => {
      const current = prev[group.id] ?? []
      if (isSingle) {
        const deselect = current.includes(modId) && group.min === 0
        return { ...prev, [group.id]: deselect ? [] : [modId] }
      }
      if (current.includes(modId)) {
        return { ...prev, [group.id]: current.filter(id => id !== modId) }
      }
      // One allowed: the new one takes its place. It used to do nothing, with no word why.
      if (group.max === 1) return { ...prev, [group.id]: [modId] }
      if (group.max > 0 && current.length >= group.max) { setValidationError('You can pick up to ' + group.max + ' in "' + group.name + '". Take one off first.'); return prev }
      return { ...prev, [group.id]: [...current, modId] }
    })
  }

  /** A drink's sizes, few enough to stand in a row. */
  const isSize = (g: ModGroup) => !!look && /size/i.test(g.name) && g.max <= 1 && g.options.length >= 2 && g.options.length <= 5

  // ── Price computation ──────────────────────────────────────────────────────
  const selectedFlat: ModOption[] = modifierGroups.flatMap(g =>
    (selectedMods[g.id] ?? [])
      .map(mid => g.options.find(o => o.id === mid))
      .filter((o): o is ModOption => o !== undefined)
  )
  const modsCentsPerUnit = selectedFlat.reduce((s, m) => s + (m.price_cents ?? 0), 0)
  const unitTotal = (Number(product.price) || 0) + modsCentsPerUnit / 100
  const lineTotal = unitTotal * qty

  // ── The picture: the order itself ──────────────────────────────────────────
  const groupNames = useMemo(() => modifierGroups.map(g => g.name), [modifierGroups])
  const kind = foodKind(product.name, groupNames)
  const picked = selectedFlat.map(o => o.name)
  const sizes = modifierGroups.find(g => /size/i.test(g.name))
  const sizeAt = sizes ? sizes.options.findIndex(o => (selectedMods[sizes.id] ?? []).includes(o.id)) : -1
  const look = drinkLook(product.name, picked, sizes && sizes.options.length > 1 && sizeAt >= 0 ? sizeAt / (sizes.options.length - 1) : 0.6)
  const food = look ? null : foodPicture(product, groupNames, selectedFlat, modifierGroups.flatMap(g => g.options))
  const live = !!(look || food)
  const showLive = live && !(photo && product.image_url)
  const scene = look ? sceneColour(look) : SCENES[kind ?? ''] ?? '#7a3a1d'

  // ── Save to favourites ─────────────────────────────────────────────────────
  const saveFavourite = async () => {
    // Signed out, the heart did nothing at all; and it turned "saved" whatever the server answered.
    setValidationError(null)
    const res = await fetch('/api/public/cx/' + slug + '/favourites', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ product_id: product.id, nickname: product.name }),
    }).catch(() => null)
    if (res?.ok) { setSaved(true); return }
    if (res?.status === 401) { window.location.href = '/' + slug + '/onboarding?next=' + encodeURIComponent('/' + slug + '/item/' + product.id); return }
    setValidationError('This could not be saved just now. Please try again.')
  }

  // ── Add to cart ────────────────────────────────────────────────────────────
  const handleAddToCart = () => {
    setValidationError(null)
    for (const g of modifierGroups) {
      const left = g.options.filter(o => !o.out).length
      if (left > 0 && (selectedMods[g.id]?.length ?? 0) < Math.min(left, Math.max(g.min, g.required ? 1 : 0))) {
        setValidationError('Please choose an option for "' + g.name + '"')
        return
      }
    }

    const mods = modifierGroups.flatMap(g =>
      (selectedMods[g.id] ?? []).map(mid => {
        const opt = g.options.find(o => o.id === mid)
        return { id: mid, name: opt?.name ?? '', price_cents: opt?.price_cents ?? 0 }
      })
    )

    try {
      const raw = localStorage.getItem('aria_cart_items_' + slug)
      const cart: CartItem[] = raw ? (JSON.parse(raw) as CartItem[]) : []
      const modKey = JSON.stringify(mods.map(m => m.id).sort())
      const idx = cart.findIndex(
        i => i.product_id === product.id && (i.note ?? '') === ask.trim() &&
          JSON.stringify((i.modifiers ?? []).map(m => m.id).sort()) === modKey
      )
      if (idx >= 0) {
        cart[idx].quantity = Math.min(20, cart[idx].quantity + qty)
      } else {
        cart.push({
          product_id: product.id,
          product_name: product.name,
          price: Number(product.price) || 0,
          image_url: product.image_url,
          quantity: qty,
          modifiers: mods,
          ...(ask.trim() ? { note: ask.trim() } : {}),
        })
      }
      localStorage.setItem('aria_cart_items_' + slug, JSON.stringify(cart))
      localStorage.setItem('aria_cart_' + slug, String(cart.reduce((s, i) => s + i.quantity, 0)))
      setBag(cart.reduce((s, i) => s + i.quantity, 0))
    } catch { window.location.href = '/' + slug + '/cart'; return }

    // It stays on the page, so a second one or another item is one tap; the bag is one tap too.
    setAdded(true); setQty(1); setAsk(''); setFly(f => f + 1); setApart(false)
  }

  const soldOut = isSoldOut(product)
  const available = product.is_active !== false && !soldOut

  return (
    <div style={{ minHeight: '100dvh', background: BG, fontFamily: FB, color: INK, maxWidth: '28rem', margin: '0 auto' }}>
      <style>{'*, *::before, *::after { box-sizing: border-box } @keyframes cx-pop { from { transform: scale(0.6); opacity: 0 } } @keyframes cx-to-bag { 0% { transform: translate(-50%, 0) scale(1); opacity: 1 } 60% { opacity: 1 } 100% { transform: translate(calc(-50% - 22vw), 62vh) scale(0.12); opacity: 0 } } @media (prefers-reduced-motion: reduce) { .cx-fly { display: none } }'}</style>

      {/* ── Hero image ── */}
      <div ref={stage} style={{
        ...(showLive ? { paddingTop: 92, paddingBottom: 60 } : { height: 300 }), position: 'relative', flexShrink: 0, overflow: 'hidden',
        transition: 'background-color 400ms', ...(showLive ? { backgroundColor: scene, borderRadius: '0 0 32px 32px' } : {}),
        background: showLive ? 'radial-gradient(circle at 50% 42%, rgba(255,255,255,0.22), rgba(255,255,255,0) 62%) ' + scene : product.image_url
          ? ('url(' + product.image_url + ') center/cover no-repeat ' + PHOTO)
          : 'linear-gradient(160deg, #e8e4dc 0%, #f5f3ef 100%)',
      }}>
        {!showLive && !product.image_url && <ItemLetter name={product.name} size={150} />}
        {showLive && look && <LiveCup look={look} name={product.name} apart={apart} notes={notes} pour sealed={added ? { colour: '#2d5240', shop: shop || product.name } : null} />}
        {showLive && food && <LiveFood picture={food} name={product.name} apart={apart} notes={notes} width={wide} />}
        {live && (
          <div style={{ position: 'absolute', left: 16, right: 16, bottom: 12, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            {showLive ? (
              <button className="cx-focus" onClick={() => setApart(a => !a)} aria-pressed={apart} style={{ minHeight: 44, padding: '0 16px', borderRadius: 22, border: 'none', background: apart ? ACCENT : 'rgba(255,255,255,0.92)', color: INK, fontFamily: FB, fontSize: 14, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Layers size={17} aria-hidden /> {apart ? 'Put it together' : look ? "See what's in it" : 'Take it apart'}
              </button>
            ) : <span />}
            {product.image_url && (
              <button className="cx-focus" onClick={() => { setPhoto(p => !p); setApart(false) }} style={{ minHeight: 44, padding: '0 16px', borderRadius: 22, border: 'none', background: 'rgba(255,255,255,0.92)', color: INK, fontFamily: FB, fontSize: 14, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                {showLive ? <><ImageIcon size={17} aria-hidden /> Photo</> : <><Sparkles size={17} aria-hidden /> Build it</>}
              </button>
            )}
          </div>
        )}
        {/* Choosing happens further down the page, so a small one follows and changes as you tap. */}
        {showLive && away && (
          <button className="cx-focus" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Back up to the picture" style={{ position: 'fixed', top: 14, right: 'max(14px, calc(50vw - 14rem + 14px))', width: 104, height: 104, borderRadius: 30, border: '3px solid ' + WHITE, background: scene, overflow: 'hidden', zIndex: 95, padding: 0, cursor: 'pointer', boxShadow: '0 10px 26px rgba(0,0,0,0.28)', animation: 'cx-pop 260ms cubic-bezier(0.22,1,0.36,1)' }}>
            <span aria-hidden style={{ position: 'absolute', left: 49, top: 49, width: 0, height: 0 }}>
              <span style={{ position: 'absolute', width: 300, height: 330, left: -150, top: -165, transform: 'scale(0.3)', display: 'block' }}>{look ? <LiveCup look={look} name={product.name} height={300} /> : food ? <LiveFood picture={food} name={product.name} width={300} /> : null}</span>
            </span>
          </button>
        )}
        {fly > 0 && product.image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={fly} className="cx-fly" src={product.image_url} alt="" style={{ position: 'fixed', left: '50%', top: 150, width: 170, height: 170, objectFit: 'contain', zIndex: 1100, pointerEvents: 'none', animation: 'cx-to-bag 620ms cubic-bezier(0.5,0,0.75,0.4) forwards' }} />
        )}
        <a
          className="cx-focus"
          href={'/' + slug + '/menu'}
          aria-label={words.food ? 'Back to the menu' : 'Back to the shop'}
          style={{
            position: 'absolute', top: 52, left: 20,
            background: 'rgba(255,255,255,0.85)', backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            width: 44, height: 44, borderRadius: '50%',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            textDecoration: 'none',
          }}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round">
            <path d="M11 4L6 9l5 5"/>
          </svg>
        </a>
      </div>

      {/* ── Content ── */}
      <div style={{ padding: '24px 20px 0' }}>
        {product.category && (
          <p style={{ fontFamily: FB, fontSize: 12, color: INK_MUTED, margin: '0 0 8px' }}>
            {product.category}
          </p>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
          <h1 style={{ fontFamily: FD, fontStyle: 'italic', fontSize: 34, margin: 0, color: INK, lineHeight: 1.1, flex: 1, paddingRight: 12 }}>
            {product.name}
          </h1>
          <span style={{ fontFamily: FD, fontStyle: 'italic', fontSize: 28, color: INK, fontWeight: 700, flexShrink: 0 }}>
            {/* The price of the drink as it stands, extras in it, so nothing is added at the last step. */}
            {'$' + unitTotal.toFixed(2)}
          </span>
        </div>

        {stock && <p data-stock style={{ fontFamily: FB, fontSize: 15, color: INK, lineHeight: 1.5, margin: '0 0 12px' }}>{stock}</p>}

        {product.description && (
          <p style={{ fontFamily: FB, fontSize: 15, color: INK_MUTED, lineHeight: 1.6, margin: '0 0 20px' }}>
            {product.description}
          </p>
        )}

        {dietaryTags.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <p style={{ fontFamily: FB, fontSize: 12, fontWeight: 700, color: INK_MUTED, margin: '0 0 8px' }}>
              Dietary
            </p>
            <div>{dietaryTags.map(t => <TagChip key={t} label={t} green />)}</div>
          </div>
        )}

        {allergens.length > 0 && (
          <div style={{ marginBottom: 20 }}>
            <p style={{ fontFamily: FB, fontSize: 12, fontWeight: 700, color: INK_MUTED, margin: '0 0 8px' }}>
              Allergens
            </p>
            <div>{allergens.map(a => <TagChip key={a} label={a} />)}</div>
          </div>
        )}

        {!available && (
          <div style={{ background: 'rgba(220,38,38,0.08)', borderRadius: 12, padding: '12px 16px', marginBottom: 20 }}>
            <p style={{ fontFamily: FB, fontSize: 14, color: DANGER, margin: 0, fontWeight: 600 }}>
              {soldOut ? 'Sold out' : 'Currently unavailable'}
            </p>
          </div>
        )}

        {/* ── Modifier groups ── */}
        {modifierGroups.map(group => {
          const isSingle = group.selection_type !== 'multi' && group.selection_type !== 'multi_quantity' && group.max <= 1
          const current = selectedMods[group.id] ?? []
          return (
            <div key={group.id} style={{ marginBottom: 24 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 }}>
                <p style={{ fontFamily: FB, fontSize: 14, fontWeight: 700, color: INK, margin: 0 }}>
                  {group.name}
                </p>
                {group.required && (
                  <span style={{ fontFamily: FB, fontSize: 11, fontWeight: 600, color: DANGER }}>Required</span>
                )}
                {!isSingle && !group.required && group.max > 1 && (
                  <span style={{ fontFamily: FB, fontSize: 11, color: INK_MUTED }}>
                    {'Pick up to ' + group.max}
                  </span>
                )}
              </div>
              {/* Sizes are told apart by looking, not by reading. */}
              {isSize(group) && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(' + group.options.length + ', minmax(0, 1fr))', gap: 6 }}>
                  {group.options.map((opt, i) => {
                    const on = current.includes(opt.id), h = 28 + (24 * i) / Math.max(1, group.options.length - 1)
                    return (
                      <button key={opt.id} className="cx-focus" aria-pressed={on} disabled={opt.out} onClick={() => toggleMod(group, opt.id)} style={{ minHeight: 116, padding: '8px 2px', border: 'none', background: 'none', fontFamily: FB, color: INK, cursor: opt.out ? 'default' : 'pointer', opacity: opt.out ? 0.5 : 1, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                        <span aria-hidden style={{ width: 64, height: 64, borderRadius: 32, background: on ? ACCENT : 'transparent', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: 6, transition: 'background-color 180ms' }}>
                          <svg width={h * 0.82} height={h} viewBox="0 0 41 50"><path d="M5 9 H36 L31.5 45 Q31 48 28 48 H13 Q10 48 9.5 45 Z" fill={on ? INK : WHITE} stroke={INK} strokeWidth="2" strokeLinejoin="round" /><rect x="2" y="3" width="37" height="6" rx="2.5" fill={on ? INK : WHITE} stroke={INK} strokeWidth="2" /></svg>
                        </span>
                        <span style={{ fontSize: 14, fontWeight: on ? 700 : 500, marginTop: 4 }}>{opt.name}</span>
                        <span style={{ fontSize: 12, color: INK_MUTED }}>{opt.out ? 'Run out today' : opt.price_cents !== 0 ? money(opt.price_cents) : 'Included'}</span>
                      </button>
                    )
                  })}
                </div>
              )}
              {!isSingle && (food || group.options.length > 3) && (
                <div style={{ background: WHITE, borderRadius: 20, padding: '4px 14px', boxShadow: '0 2px 12px rgba(0,0,0,0.06)' }}>
                  {group.options.map((opt, i) => {
                    const on = current.includes(opt.id), pic = optionPicture(food ? kind : null, opt.name)
                    return (
                      <button key={opt.id} className="cx-focus" role="switch" aria-checked={on} disabled={opt.out} onClick={() => toggleMod(group, opt.id)}
                        style={{ width: '100%', minHeight: 60, display: 'flex', alignItems: 'center', gap: 12, background: 'none', border: 'none', borderTop: i ? '1px solid rgba(0,0,0,0.07)' : 'none', padding: '8px 0', fontFamily: FB, color: INK, textAlign: 'left', cursor: opt.out ? 'default' : 'pointer', opacity: opt.out ? 0.5 : 1 }}>
                        {food && <span aria-hidden style={{ position: 'relative', width: 46, height: 46, borderRadius: 14, background: BG, flexShrink: 0, overflow: 'hidden' }}>
                          {pic && <span style={{ position: 'absolute', left: 23, top: 23 }}><CutOut src={pic.src} bounds={pic.bounds} width={pic.bounds[2] - pic.bounds[0] < 90 ? 14 : 38} /></span>}
                        </span>}
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: 'block', fontSize: 15, fontWeight: 600 }}>{opt.name}</span>
                          <span style={{ display: 'block', fontSize: 13, color: INK_MUTED }}>{opt.out ? 'Run out today' : opt.price_cents !== 0 ? money(opt.price_cents) : 'No extra cost'}</span>
                        </span>
                        <Switch on={on} />
                      </button>
                    )
                  })}
                </div>
              )}
              {!isSize(group) && (isSingle || !(food || group.options.length > 3)) && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {group.options.map(opt => {
                  const on = current.includes(opt.id)
                  return (
                    <button
                      key={opt.id}
                      onClick={() => toggleMod(group, opt.id)}
                      aria-pressed={on}
                      disabled={opt.out}
                      className="cx-focus"
                      style={{
                        minHeight: 44, padding: '9px 16px', borderRadius: 12,
                        background: on ? ACCENT : 'rgba(255,255,255,0.72)',
                        backdropFilter: 'blur(8px)',
                        WebkitBackdropFilter: 'blur(8px)',
                        color: on ? ACCENT_TEXT : INK,
                        border: on ? ('2px solid ' + ACCENT) : '1.5px solid rgba(0,0,0,0.10)',
                        fontFamily: FB, fontSize: 14, fontWeight: on ? 700 : 400,
                        cursor: opt.out ? 'default' : 'pointer', opacity: opt.out ? 0.5 : 1,
                        boxShadow: on ? 'none' : '0 1px 4px rgba(0,0,0,0.05)',
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                      }}
                    >
                      {opt.name}
                      {opt.out && <span style={{ fontSize: 12 }}>· run out today</span>}
                      {!opt.out && opt.price_cents !== 0 && (
                        <span style={{ fontSize: 12, opacity: 0.75 }}>
                          {money(opt.price_cents)}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>}
            </div>
          )
        })}

        {available && <label style={{ display: 'grid', gap: 8, fontFamily: FB, fontSize: 14, fontWeight: 700, color: INK, marginBottom: 20 }}>Anything to add?<input className="cx-focus" value={ask} onChange={e => setAsk(e.target.value)} maxLength={200} placeholder={words.noteHint} style={{ width: '100%', minHeight: 50, borderRadius: 14, border: '1.5px solid rgba(10,10,10,0.16)', background: WHITE, padding: '12px 14px', fontFamily: FB, fontSize: 16, fontWeight: 400, color: INK }} /></label>}

        {validationError && (
          <div ref={problem} role="alert" style={{ background: 'rgba(220,38,38,0.08)', borderRadius: 10, padding: '10px 14px', marginBottom: 16 }}>
            <p style={{ fontFamily: FB, fontSize: 13, color: DANGER, margin: 0 }}>
              {validationError}
            </p>
          </div>
        )}
      </div>

      {/* Bottom spacer so content isn't hidden under CTA */}
      <div style={{ height: 160 }} />

      {/* ── Sticky CTA panel ── */}
      <div style={{
        position: 'fixed', bottom: 90,
        left: '50%', transform: 'translateX(-50%)',
        width: 'calc(100vw - 32px)', maxWidth: 'calc(28rem - 32px)',
        zIndex: 90,
        background: 'rgba(243,239,228,0.96)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        borderRadius: 20,
        border: '1px solid rgba(0,0,0,0.06)',
        boxShadow: '0 8px 32px rgba(0,0,0,0.12)',
        padding: '12px 14px',
      }}>
        {added && (
          <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, paddingBottom: 10, fontFamily: FB, fontSize: 14, color: INK }}>
            <span style={{ width: 24, height: 24, borderRadius: 12, background: INK, color: ACCENT, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Check size={15} aria-hidden /></span>
            <span style={{ flex: 1 }}>In your cart</span>
            <a className="cx-focus" href={'/' + slug + '/cart'} style={{ minHeight: 44, padding: '0 16px', borderRadius: 22, background: INK, color: WHITE, display: 'inline-flex', alignItems: 'center', fontWeight: 600, textDecoration: 'none' }}>{'View cart (' + bag + ')'}</a>
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>

          {/* Save / heart */}
          <button
            className="cx-focus" onClick={() => void saveFavourite()}
            disabled={saved}
            aria-label="Save to favourites"
            style={{
              flexShrink: 0, width: 44, height: 44, borderRadius: 12,
              border: '1.5px solid rgba(0,0,0,0.10)',
              background: saved ? ACCENT : 'rgba(255,255,255,0.85)',
              color: saved ? ACCENT_TEXT : INK,
              cursor: saved ? 'default' : 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            <svg width="18" height="18" viewBox="0 0 20 20"
              fill={saved ? ACCENT_TEXT : 'none'}
              stroke={saved ? ACCENT_TEXT : INK}
              strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 17l-7-7a4 4 0 015.66-5.66L10 5.66l1.34-1.32A4 4 0 0117 10l-7 7z"/>
            </svg>
          </button>

          {/* Qty stepper */}
          <div style={{
            display: 'flex', alignItems: 'center',
            background: 'rgba(0,0,0,0.06)', borderRadius: 10, padding: '0 4px',
          }}>
            <button
              className="cx-focus" onClick={() => setQty(q => Math.max(1, q - 1))}
              aria-label="One less"
              style={{
                width: 38, height: 44, border: 'none', background: 'none',
                fontFamily: FB, fontSize: 20, fontWeight: 700,
                color: qty === 1 ? INK_MUTED : INK,
                cursor: qty === 1 ? 'default' : 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              {'−'}
            </button>
            <span style={{
              fontFamily: FB, fontSize: 15, fontWeight: 700, color: INK,
              minWidth: 22, textAlign: 'center',
            }}>
              {qty}
            </span>
            <button
              className="cx-focus" onClick={() => setQty(q => Math.min(20, q + 1))}
              aria-label="One more"
              style={{
                width: 38, height: 44, border: 'none', background: 'none',
                fontFamily: FB, fontSize: 20, fontWeight: 700, color: INK,
                cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              {'+'}
            </button>
          </div>

          {/* Add to cart */}
          <button
            className="cx-focus" onClick={() => { if (available) handleAddToCart() }}
            disabled={!available}
            style={{
              flex: 1, height: 44, borderRadius: 12,
              background: available ? ACCENT : 'rgba(0,0,0,0.10)',
              color: available ? ACCENT_TEXT : INK_MUTED,
              border: 'none',
              fontFamily: FB, fontSize: 14, fontWeight: 700,
              cursor: available ? 'pointer' : 'default',
            }}
          >
            {available
              ? ((added ? 'Add another · $' : 'Add to cart · $') + lineTotal.toFixed(2))
              : soldOut ? 'Sold out' : 'Unavailable'}
          </button>
        </div>
      </div>

      <CxTabBar slug={slug} active="item" cartCount={bag} />
    </div>
  )
}