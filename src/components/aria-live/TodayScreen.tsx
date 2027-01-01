'use client'
import './aria-live.css'
import { useEffect, useRef, useState } from 'react'

/** ARIA-LIVE-1 — the Today screen. Everything on it is in lib/aria-live/today.ts; this puts it on the page and takes it away again. */
export default function TodayScreen({ practice = false }: { practice?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), [plain, setPlain] = useState(false)
  useEffect(() => {
    let stop = () => {}, off = false
    void Promise.all([import('@/lib/aria-live/today'), import('@/lib/aria-live/character')]).then(([t, c]) => {
      if (off || !ref.current) return
      if (!c.can3D()) { setPlain(true); return }
      stop = t.mountToday(ref.current, { practice, keepDetail: new URLSearchParams(window.location.search).has('detail'), onExit: () => window.location.assign('/dashboard'), onLost: () => setPlain(true) })
    }).catch(() => { if (!off) setPlain(true) })
    return () => { off = true; stop() }
  }, [practice])
  return <main className="al-page">
    {plain ? <div style={{ padding: 28, maxWidth: 360, color: '#17342a', font: '400 17px/1.5 var(--font-body, Outfit), system-ui, sans-serif' }}><p>This device can’t draw Aria in 3D. Everything she does here is on your dashboard too.</p><p><a href="/dashboard" style={{ color: '#17342a', fontWeight: 600, display: 'inline-block', padding: '12px 0' }}>Go to the dashboard</a></p></div>
      : <div ref={ref} className="al-app" />}
  </main>
}
