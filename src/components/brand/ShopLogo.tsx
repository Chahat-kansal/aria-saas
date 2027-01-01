'use client'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

/**
 * MS-BRAND — the shop's logo on a page a customer sees. No logo, or one that will not load (an offline till),
 * draws `fallback` instead: nothing when the name already stands beside it, so there is never an empty box.
 */
export function ShopLogo({ src, size = 48, round = false, fallback = null, style }: {
  src: string | null | undefined; size?: number; round?: boolean; fallback?: ReactNode; style?: CSSProperties
}) {
  const [bad, setBad] = useState<string | null>(null), ref = useRef<HTMLImageElement>(null)
  // A picture that failed before the page was live says nothing: ask it.
  useEffect(() => { const i = ref.current; if (src && i?.complete && !i.naturalWidth) setBad(src) }, [src])
  if (!src || bad === src) return <>{fallback}</>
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
