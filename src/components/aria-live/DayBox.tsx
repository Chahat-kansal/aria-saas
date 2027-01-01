'use client'
import './aria-live.css'
import { useEffect, useRef } from 'react'

/** ARIA-LIVE-1 — the whole Today screen, in a box beside whatever page the owner is on. The same code as /today, on the same real shop. */
export default function DayBox({ onClose, onAsk, onOpen, onPlain, begin }: { /** Go straight to one job. */ begin?: { job: 'stock' | 'shift' | 'price'; id?: string } | null; onClose: () => void; onAsk: () => void; onOpen: (route: string, name: string) => void; /** This device cannot draw it. */ onPlain: () => void }) {
  const from = useRef(begin), ref = useRef<HTMLDivElement>(null), now = useRef({ onClose, onAsk, onOpen, onPlain }); now.current = { onClose, onAsk, onOpen, onPlain }
  useEffect(() => {
    let stop = () => {}, off = false
    void Promise.all([import('@/lib/aria-live/today'), import('@/lib/aria-live/character')]).then(([t, c]) => {
      if (off || !ref.current) return
      if (!c.can3D()) { now.current.onPlain(); return }
      stop = t.mountToday(ref.current, { begin: from.current ?? undefined, onExit: () => now.current.onClose(), onAsk: () => now.current.onAsk(), onOpen: (r, n) => now.current.onOpen(r, n), onLost: () => now.current.onPlain() })
      ref.current.focus({ preventScroll: true })
    }).catch(() => { if (!off) now.current.onPlain() })
    return () => { off = true; stop() }
  }, [])
  return <section className="al-daybox" role="dialog" aria-label="Aria" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}><div ref={ref} className="al-app" tabIndex={-1} /></section>
}
