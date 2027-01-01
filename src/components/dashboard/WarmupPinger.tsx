'use client'
import { useEffect } from 'react'
import { inCanopyWindow } from '@/lib/canopy/in-window'

// Routes that support GET — safe to warmup with GET
// POST-only routes (daily-briefing, business-brain, ask) are NOT pinged
// to avoid 405 errors in the console. Cold start latency on those is
// acceptable since they're user-triggered, not background.
const WARM_ROUTES = [
  '/api/health',
  '/api/aria/live-intelligence',
]

// SPEED-1 — the pings went out in the same second as the page's own requests and competed with them.
// They only exist to keep a function warm for later clicks, so they wait until the page has loaded.
export const WARMUP_DELAY_MS = 10_000

export default function WarmupPinger() {
  useEffect(() => {
    if (inCanopyWindow() || window.self !== window.top) return // every open window would ping, on the desktop and on the phone
    // Stagger the pings slightly to avoid hammering on mount
    const timers = WARM_ROUTES.map((url, i) =>
      setTimeout(() => {
        fetch(url, { method: 'GET' }).catch(() => {})
      }, WARMUP_DELAY_MS + i * 200))
    return () => timers.forEach(clearTimeout)
  }, [])
  return null
}
