'use client'
import { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'

import FlipBoard, { type PickupOrder as Order } from '@/components/pickup/FlipBoard'
import PickupList from '@/components/pickup/PickupList'

/** Each screen remembers its own choice. */
const VIEW = 'aria_pickup_view'

// SECURITY-P5 Tier 4 — reads via /api/public/pickup-display/[outlet_id] (supabaseAdmin, server-
// side) instead of a direct anon-key Supabase query; see that route's comment for why.
export default function PickupDisplayPage() {
  const { outlet_id } = useParams<{ outlet_id: string }>()
  const [preparing, setPreparing] = useState<Order[]>([])
  const [ready,     setReady]     = useState<Order[]>([])
  const [bizName,   setBizName]   = useState('')
  const [logo,      setLogo]      = useState<string | null>(null)

  const [problem,   setProblem]   = useState('')
  const [tz,        setTz]        = useState('Australia/Melbourne')
  // The clock starts in the browser. Printed on the server it never matched, and React rebuilt the whole screen.
  const [now,       setNow]       = useState('')
  const [plain,     setPlain]     = useState(false)
  useEffect(() => { try { setPlain(localStorage.getItem(VIEW) === 'list') } catch { /* private mode */ } }, [])
  const setView = (v: 'board' | 'list') => { setPlain(v === 'list'); try { localStorage.setItem(VIEW, v) } catch { /* private mode */ } }

  useEffect(() => {
    let live = true
    async function fetchOrders() {
      try {
        const res = await fetch(`/api/public/pickup-display/${outlet_id}`, { cache: 'no-store' })
        const d = await res.json() as { bizName?: string; logo_url?: string | null; timezone?: string; orders?: Order[]; error?: string }
        if (!live) return
        if (!res.ok) { setProblem(d.error ?? 'The screen could not load. It will try again.'); return }
        setProblem('')
        if (d.bizName) setBizName(d.bizName)
        setLogo(d.logo_url ?? null)
        if (d.timezone) setTz(d.timezone)
        setPreparing((d.orders ?? []).filter(o => o.status !== 'ready'))
        setReady((d.orders ?? []).filter(o => o.status === 'ready'))
      } catch { if (live) setProblem('No connection. The orders below may be out of date.') }
    }
    fetchOrders()
    const t = setInterval(fetchOrders, 5000)
    return () => { live = false; clearInterval(t) }
  }, [outlet_id])

  useEffect(() => {
    const show = () => setNow(new Date().toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: tz }))
    show()
    const t = setInterval(show, 1000)
    return () => clearInterval(t)
  }, [tz])

  const change = <button type="button" onClick={() => setView(plain ? 'board' : 'list')} style={{ minHeight: 44, padding: '0 16px', borderRadius: 99, border: '1px solid rgba(255,255,255,.3)', background: 'transparent', color: 'rgba(255,255,255,.75)', fontSize: 15, fontFamily: 'inherit', cursor: 'pointer' }}>{plain ? 'Flip board' : 'Plain list'}</button>
  const screen = { bizName, logo, now, problem, preparing, ready, change }
  return plain ? <PickupList {...screen} /> : <FlipBoard {...screen} />
}
