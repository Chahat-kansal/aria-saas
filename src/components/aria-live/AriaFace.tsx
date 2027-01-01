'use client'
/** ARIA-LIVE-1 — a picture of whoever Aria is on this device: for small places, and wherever the live one is not drawn. */
import { useEffect, useState } from 'react'
import { DRESS_EVENT, DRESS_KEY, readDress, type Dress, type Who } from '@/lib/aria-live/dress'

export default function AriaFace({ size, className }: { size?: number; className?: string }) {
  const [who, set] = useState<Who | null>(null)
  useEffect(() => {
    try { set(readDress(localStorage.getItem(DRESS_KEY)).who) } catch { set(readDress(null).who) }
    const f = (e: Event) => set((e as CustomEvent<Dress>).detail.who); window.addEventListener(DRESS_EVENT, f); return () => window.removeEventListener(DRESS_EVENT, f)
  }, [])
  // eslint-disable-next-line @next/next/no-img-element
  return who ? <img src={`/aria-live/${who}.webp`} alt="" width={size ?? 200} height={size ?? 200} className={className} draggable={false} /> : null
}
