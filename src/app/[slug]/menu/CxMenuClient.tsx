'use client'
/** ONE-MENU — the shop's menu, in the same look as the home and item pages. Every link to "the menu" ends here. */
import { isSoldOut } from '@/lib/products/availability'
import { useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { Plus, ScanLine, Search, Share2, X } from 'lucide-react'
import { CxTabBar } from '../CxTabBar'
import { useVenue } from '@/components/public/venue'
import { ItemLetter } from '@/components/public/ItemPicture'
import type { OpeningStatus } from '@/lib/public/opening-status'
import { CX } from '@/components/cx/tokens'
import '@/components/cx/cx.css'

const { cream: BG, white: WHITE, ink: INK, lime: LIME, muted: MUTED, display: FD, body: FB } = CX
const LINE = 'rgba(10,10,10,0.1)', AMBER = '#8a4b17'
const money = (n: number) => '$' + (Number(n) || 0).toFixed(2)

export interface CxCategory { id: string; name: string; sort_order: number | null }
export interface CxProduct {
  id: string; name: string; description: string | null; price: number; image_url: string | null; category_id: string | null
  featured: boolean | null; sort_order: number | null; status?: string | null; badge?: string | null
  is_gluten_free?: boolean | null; is_vegan?: boolean | null; is_vegetarian?: boolean | null
}
const DIETS = [
  { key: 'gf', label: 'Gluten free', short: 'GF', has: (p: CxProduct) => !!p.is_gluten_free },
  { key: 'v', label: 'Vegetarian', short: 'V', has: (p: CxProduct) => !!p.is_vegetarian },
  { key: 'vg', label: 'Vegan', short: 'VG', has: (p: CxProduct) => !!p.is_vegan },
] as const
const round = { width: 44, height: 44, borderRadius: 22, border: 'none', background: WHITE, color: INK, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 } as const

function Card({ p, href, wide }: { p: CxProduct; href: string; wide?: boolean }) {
  const out = isSoldOut(p), diets = DIETS.filter(d => d.has(p) && !(d.key === 'v' && p.is_vegan))
  return (
    <a className="cx-focus" href={href} aria-label={p.name + ', ' + money(p.price) + (out ? ', sold out' : '')} style={{ display: 'flex', flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'center' : 'stretch', gridColumn: wide ? '1 / -1' : undefined, background: WHITE, borderRadius: 22, overflow: 'hidden', color: INK, textDecoration: 'none', opacity: out ? 0.55 : 1, minWidth: 0 }}>
      <span style={{ position: 'relative', flexShrink: 0, width: wide ? '44%' : '100%', height: wide ? 156 : 132, padding: 12, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {/* Loads as it comes near the screen: 74 photos at once was about 13 MB on a phone. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {p.image_url ? <img src={p.image_url} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : <ItemLetter name={p.name} size={52} />}
      </span>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', padding: wide ? '16px 14px 14px 4px' : '2px 14px 12px' }}>
        {p.badge && <span style={{ alignSelf: 'flex-start', background: LIME, borderRadius: 8, padding: '2px 8px', fontSize: 12, fontWeight: 600, marginBottom: 6 }}>{p.badge}</span>}
        <span style={{ fontSize: wide ? 18 : 15, fontWeight: 600, lineHeight: 1.25, overflowWrap: 'anywhere' }}>{p.name}</span>
        {p.description && <span style={{ fontSize: 13, color: MUTED, lineHeight: 1.35, marginTop: 2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{p.description}</span>}
        {diets.length > 0 && <span style={{ fontSize: 12, color: MUTED, marginTop: 4 }}>{diets.map(d => d.label).join(', ')}</span>}
        <span style={{ marginTop: 'auto', paddingTop: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 16, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{money(p.price)}</span>
          {out ? <span style={{ fontSize: 13, fontWeight: 600, lineHeight: '36px' }}>Sold out</span> : <span aria-hidden style={{ width: 36, height: 36, borderRadius: 18, background: LIME, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Plus size={18} strokeWidth={1.75} /></span>}
        </span>
      </span>
    </a>
  )
}

export function CxMenuClient({ slug, bizName, logoUrl, categories, products, orderingEnabled = true, opening = null, dayNotice = null, menuKey = null }: {
  slug: string; bizName: string; logoUrl: string | null; categories: CxCategory[]; products: CxProduct[]
  orderingEnabled?: boolean; opening?: OpeningStatus | null; dayNotice?: string | null; menuKey?: string | null
}) {
  const { words } = useVenue()
  const [search, setSearch] = useState(''), [diet, setDiet] = useState<string[]>([])
  const [bag, setBag] = useState({ count: 0, total: 0 })
  const [qr, setQr] = useState<string | null>(null), [sharing, setSharing] = useState(false), [copied, setCopied] = useState(false)
  const sections = useRef<Record<string, HTMLElement | null>>({}), chips = useRef<Record<string, HTMLButtonElement | null>>({}), held = useRef(0)

  useEffect(() => {
    try {
      // Counted from the basket itself: the separate number stayed behind when the basket was emptied elsewhere.
      const items = JSON.parse(localStorage.getItem('aria_cart_items_' + slug) ?? '[]') as Array<{ quantity: number; price: number; modifiers?: Array<{ price_cents: number }> }>
      setBag({ count: items.reduce((s, i) => s + i.quantity, 0), total: items.reduce((s, i) => s + i.quantity * ((Number(i.price) || 0) + (i.modifiers ?? []).reduce((m, x) => m + (x.price_cents || 0), 0) / 100), 0) })
      // A link to one menu ("Breakfast") keeps that menu's prices through to the order.
      if (menuKey) sessionStorage.setItem('aria_menu_' + slug, menuKey); else sessionStorage.removeItem('aria_menu_' + slug)
    } catch { /* private window */ }
  }, [slug, menuKey])

  const q = search.trim().toLowerCase()
  const groups = useMemo(() => {
    const fits = (p: CxProduct) => (!q || p.name.toLowerCase().includes(q) || (p.description ?? '').toLowerCase().includes(q)) && DIETS.every(d => !diet.includes(d.key) || d.has(p))
    const known = new Set(categories.map(c => c.id)), some = products.filter(fits)
    return [...categories, { id: 'other', name: categories.length ? 'Other' : words.list }].map(c => ({ id: c.id, name: c.name, items: some.filter(p => (c.id === 'other' ? !p.category_id || !known.has(p.category_id) : p.category_id === c.id)) })).filter(g => g.items.length)
  }, [q, diet, categories, products, words.list])
  const front = q || diet.length ? null : products.find(p => p.badge && !isSoldOut(p)) ?? products.find(p => p.featured && !isSoldOut(p)) ?? null
  const [at, setAt] = useState<string | null>(groups[0]?.id ?? null)

  // The chip follows what is on the screen, except while a tap is still scrolling there.
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const o = new IntersectionObserver(es => { if (Date.now() < held.current) return; const top = es.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (top) setAt(top.target.id.slice(4)) }, { rootMargin: '-150px 0px -65% 0px' })
    for (const g of groups) { const el = sections.current[g.id]; if (el) o.observe(el) }
    return () => o.disconnect()
  }, [groups])
  useEffect(() => { const c = at ? chips.current[at] : null; c?.parentElement?.scrollTo({ left: c.offsetLeft - 60, behavior: 'smooth' }) }, [at])

  const go = (id: string) => {
    held.current = Date.now() + 900; setAt(id)
    const el = sections.current[id]
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 76, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  const link = () => window.location.origin + '/' + slug + '/menu' + (menuKey ? '?menu=' + encodeURIComponent(menuKey) : '')
  const share = async () => {
    setSharing(true); setCopied(false)
    if (!qr) await QRCode.toDataURL(link(), { width: 440, margin: 1, color: { dark: INK, light: WHITE } }).then(setQr).catch(() => null)
  }
  const href = (id: string) => '/' + slug + '/item/' + id + (menuKey ? '?menu=' + encodeURIComponent(menuKey) : '')

  return (
    <div style={{ width: '100%', maxWidth: '28rem', margin: '0 auto', minHeight: '100dvh', background: BG, fontFamily: FB, color: INK, paddingBottom: bag.count > 0 ? 170 : 110 }}>
      <style>{`body { background: ${BG} } *, *::before, *::after { box-sizing: border-box } .cx-row::-webkit-scrollbar { display: none }`}</style>

      <header style={{ padding: '48px 18px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <a className="cx-focus" href={'/' + slug} style={{ flex: 1, minWidth: 0, minHeight: 44, display: 'flex', alignItems: 'center', gap: 10, color: INK, textDecoration: 'none' }}>
            <span style={{ width: 40, height: 40, borderRadius: 20, flexShrink: 0, overflow: 'hidden', background: logoUrl ? 'url(' + logoUrl + ') center/cover' : WHITE, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600 }}>{!logoUrl && bizName[0]}</span>
            <span style={{ fontSize: 15, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{bizName}</span>
          </a>
          <button className="cx-focus" onClick={() => void share()} aria-label={words.food ? 'Share this menu' : 'Share this shop'} style={round}><Share2 size={18} strokeWidth={1.5} /></button>
          <a className="cx-focus" href={'/' + slug + '/scan'} aria-label="Your code" style={round}><ScanLine size={18} strokeWidth={1.5} /></a>
        </div>
        <h1 style={{ fontFamily: FD, fontStyle: 'italic', fontWeight: 500, fontSize: 46, lineHeight: 1, margin: '14px 0 0' }}>{words.list}</h1>
        {opening && opening.state !== 'unknown' && <p style={{ margin: '8px 0 0', fontSize: 14, color: opening.state === 'closed' ? AMBER : MUTED }}>{opening.label}</p>}
        {!orderingEnabled && <p style={{ margin: '8px 0 0', fontSize: 14, color: MUTED }}>{words.food ? 'Online ordering is off. Please order with staff.' : 'Online ordering is off. Please buy in the shop.'}</p>}
        {/* At least as prominent as the most prominent price on the page. See lib/pos/day-surcharge.ts. */}
        {dayNotice && <p style={{ margin: '14px 0 0', fontSize: 20, fontWeight: 700, lineHeight: 1.3 }}>{dayNotice}</p>}
        <label style={{ marginTop: 16, display: 'flex', alignItems: 'center', gap: 10, minHeight: 48, borderRadius: 24, background: WHITE, padding: '0 8px 0 16px' }}>
          <Search size={18} strokeWidth={1.5} aria-hidden />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder={words.food ? 'Search the menu' : 'Search the shop'} aria-label={words.find} style={{ flex: 1, minWidth: 0, height: 48, border: 'none', outline: 'none', background: 'none', fontFamily: FB, fontSize: 16, color: INK }} />
          {search && <button className="cx-focus" onClick={() => setSearch('')} aria-label="Clear search" style={{ ...round, background: 'none' }}><X size={17} strokeWidth={1.5} /></button>}
        </label>
        {/* Only what the owner has marked: a filter with nothing behind it read as "we have nothing gluten free". */}
        {DIETS.some(d => products.some(d.has)) && <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          {DIETS.filter(d => products.some(d.has)).map(d => { const on = diet.includes(d.key); return <button key={d.key} className="cx-focus" aria-pressed={on} onClick={() => setDiet(x => (on ? x.filter(k => k !== d.key) : [...x, d.key]))} style={{ minHeight: 44, padding: '0 14px', borderRadius: 22, border: '1px solid ' + (on ? INK : LINE), background: on ? INK : 'transparent', color: on ? WHITE : INK, fontFamily: FB, fontSize: 14, cursor: 'pointer' }}>{d.label}</button> })}
        </div>}
      </header>

      {groups.length > 1 && <nav aria-label={words.list + ' sections'} style={{ position: 'sticky', top: 0, zIndex: 50, background: BG, marginTop: 8 }}>
        <div className="cx-row" style={{ display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none', padding: '8px 18px 10px', position: 'relative' }}>
          {groups.map(g => { const on = at === g.id; return <button key={g.id} ref={el => { chips.current[g.id] = el }} className="cx-focus" aria-current={on} onClick={() => go(g.id)} style={{ flexShrink: 0, minHeight: 44, padding: '0 16px', borderRadius: 22, border: 'none', background: on ? INK : 'transparent', color: on ? WHITE : INK, fontFamily: FB, fontSize: 15, fontWeight: 500, cursor: 'pointer' }}>{g.name}</button> })}
        </div>
      </nav>}

      <main style={{ padding: '8px 18px 0' }}>
        {front && <div style={{ display: 'grid', marginBottom: 24 }}><Card p={{ ...front, badge: front.badge ?? 'Featured' }} href={href(front.id)} wide /></div>}
        {groups.map(g => (
          <section key={g.id} id={'sec-' + g.id} ref={el => { sections.current[g.id] = el }} style={{ marginBottom: 28 }}>
            <h2 style={{ fontFamily: FD, fontStyle: 'italic', fontWeight: 500, fontSize: 28, lineHeight: 1.1, margin: '0 0 12px' }}>{g.name}</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>{g.items.map(p => <Card key={p.id} p={p} href={href(p.id)} />)}</div>
          </section>
        ))}
        {!groups.length && <div style={{ textAlign: 'center', padding: '48px 12px' }}>
          <p style={{ fontFamily: FD, fontStyle: 'italic', fontSize: 26, margin: '0 0 6px' }}>{q ? 'Nothing matches "' + search.trim() + '"' : diet.length ? 'Nothing here matches that' : words.empty}</p>
          {(q || diet.length > 0) && <button className="cx-focus" onClick={() => { setSearch(''); setDiet([]) }} style={{ minHeight: 46, padding: '0 20px', borderRadius: 23, border: 'none', background: INK, color: WHITE, fontFamily: FB, fontSize: 15, cursor: 'pointer', marginTop: 8 }}>See everything</button>}
        </div>}
        {words.food && groups.length > 0 && <p style={{ fontSize: 13, color: MUTED, textAlign: 'center', lineHeight: 1.5, margin: '8px 0 0' }}>{products.some(p => p.is_gluten_free || p.is_vegan || p.is_vegetarian) ? 'Dietary notes are set by the venue. Check with staff if you have an allergy.' : 'Please ask staff about allergies before you order.'}</p>}
      </main>

      {bag.count > 0 && <a className="cx-focus" href={'/' + slug + '/cart'} style={{ position: 'fixed', left: 0, right: 0, margin: '0 auto', bottom: 88, width: 'calc(100% - 32px)', maxWidth: '26rem', minHeight: 54, zIndex: 900, borderRadius: 27, background: INK, color: WHITE, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 22px', fontSize: 16, fontWeight: 600, textDecoration: 'none', boxShadow: '0 10px 26px rgba(0,0,0,0.25)' }}>
        <span>{'View cart (' + bag.count + ')'}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{money(bag.total)}</span>
      </a>}

      {sharing && <div role="dialog" aria-modal="true" aria-label="Share" onClick={() => setSharing(false)} style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(10,10,10,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <div onClick={e => e.stopPropagation()} style={{ background: WHITE, borderRadius: 26, padding: 22, width: '100%', maxWidth: 320, textAlign: 'center' }}>
          <p style={{ fontFamily: FD, fontStyle: 'italic', fontSize: 28, margin: '0 0 12px' }}>{bizName}</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {qr ? <img src={qr} alt="Code to scan for this page" style={{ width: 220, height: 220 }} /> : <div style={{ height: 220 }} />}
          <button className="cx-focus" onClick={() => void navigator.clipboard.writeText(link()).then(() => setCopied(true)).catch(() => {})} style={{ width: '100%', minHeight: 48, marginTop: 14, borderRadius: 24, border: 'none', background: INK, color: WHITE, fontFamily: FB, fontSize: 16, fontWeight: 600, cursor: 'pointer' }}>{copied ? 'Link copied' : 'Copy the link'}</button>
          <button className="cx-focus" onClick={() => setSharing(false)} style={{ width: '100%', minHeight: 46, marginTop: 4, border: 'none', background: 'none', color: INK, fontFamily: FB, fontSize: 15, cursor: 'pointer' }}>Close</button>
        </div>
      </div>}

      <CxTabBar slug={slug} active="menu" cartCount={bag.count} />
    </div>
  )
}
