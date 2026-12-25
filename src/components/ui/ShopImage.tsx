'use client'
import { useEffect, useRef, useState, type ImgHTMLAttributes } from 'react'
import { smallImage } from '@/lib/ui/small-image'

/** FAST-1 — a shop's picture at the width it is shown. If the small copy cannot be made, the original is shown instead of a broken picture. */
export default function ShopImage({ src, shown, alt, ...rest }: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: string; shown: number }) {
  const [failed, setFailed] = useState<string | null>(null)
  const ref = useRef<HTMLImageElement>(null)
  // It can fail before the page is awake, and then no error event is ever heard.
  useEffect(() => { const i = ref.current; if (i?.complete && i.naturalWidth === 0) setFailed(src) }, [src])
  return <img ref={ref} loading="lazy" decoding="async" {...rest} alt={alt ?? ''} src={failed === src ? src : smallImage(src, shown)} onError={() => setFailed(src)} />
}
