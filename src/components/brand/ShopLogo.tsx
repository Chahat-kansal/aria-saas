'use client'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { initials, readableOn } from '@/lib/brand/brand'

/** M84-2 — the shop's initials, for a shop with no logo. `on` is the colour it stands on: the tile is black or white, whichever shows on it, and the letters are the other one. */
export function ShopMark({ name, size = 48, round = false, on, style }: { name: string | null | undefined; size?: number; round?: boolean; on?: string; style?: CSSProperties }) {
  const letters = initials(name)
  if (!letters) return null
  const tile = on ? readableOn(on) : '#1f2421'
  return <span data-shop-mark aria-hidden="true" style={{
    width: size, height: size, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: round ? '50%' : Math.round(size * 0.22),
    background: tile, color: readableOn(tile), fontFamily: 'var(--font-body, Outfit), system-ui, sans-serif', fontStyle: 'normal', fontWeight: 600, letterSpacing: '0.01em', textTransform: 'none',
    fontSize: Math.round(size * (letters.length > 1 ? 0.38 : 0.46)), lineHeight: 1, userSelect: 'none', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact', ...style,
  }}>{letters}</span>
}

/**
 * MS-BRAND — the shop's logo on a page a customer sees. No logo, or one that will not load (an offline till),
 * draws `fallback`, else the shop's initials, so there is never an empty box. An uploaded logo always wins.
 */
export function ShopLogo({ src, name, size = 48, round = false, on, fallback, style }: {
  src: string | null | undefined; name?: string | null; size?: number; round?: boolean; on?: string; fallback?: ReactNode; style?: CSSProperties
}) {
  const [bad, setBad] = useState<string | null>(null), ref = useRef<HTMLImageElement>(null)
  // A picture that failed before the page was live says nothing: ask it.
  useEffect(() => { const i = ref.current; if (src && i?.complete && !i.naturalWidth) setBad(src) }, [src])
  if (!src || bad === src) return <>{fallback ?? <ShopMark name={name} size={size} round={round} on={on} style={style} />}</>
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} src={src} alt="" data-shop-logo width={size} height={size} onError={() => setBad(src)}
    style={{ width: size, height: size, flexShrink: 0, objectFit: 'cover', display: 'block', borderRadius: round ? '50%' : Math.round(size * 0.22), background: '#fff', ...style }} />
}

/** The black and white copy on a receipt: its own shape, never wider than the paper. */
export function ReceiptLogo({ src }: { src: string | null | undefined }) {
  const [bad, setBad] = useState<string | null>(null)
  if (!src || bad === src) return null
  return <div style={{ textAlign: 'center', marginBottom: 12 }}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={src} alt="" data-receipt-logo onError={() => setBad(src)} style={{ maxWidth: 160, maxHeight: 64, display: 'inline-block' }} />
  </div>
}
