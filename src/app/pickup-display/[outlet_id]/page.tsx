'use client'
import { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'

interface Order { id: string; order_number: string; customer_name: string; status: string; updated_at: string }

// SECURITY-P5 Tier 4 — reads via /api/public/pickup-display/[outlet_id] (supabaseAdmin, server-
// side) instead of a direct anon-key Supabase query; see that route's comment for why.
export default function PickupDisplayPage() {
  const { outlet_id } = useParams<{ outlet_id: string }>()
  const [preparing, setPreparing] = useState<Order[]>([])
  const [ready,     setReady]     = useState<Order[]>([])
  const [bizName,   setBizName]   = useState('')

  const [problem,   setProblem]   = useState('')
  const [tz,        setTz]        = useState('Australia/Melbourne')
  // The clock starts in the browser. Printed on the server it never matched, and React rebuilt the whole screen.
  const [now,       setNow]       = useState('')

  useEffect(() => {
    let live = true
    async function fetchOrders() {
      try {
        const res = await fetch(`/api/public/pickup-display/${outlet_id}`, { cache: 'no-store' })
        const d = await res.json() as { bizName?: string; timezone?: string; orders?: Order[]; error?: string }
        if (!live) return
        if (!res.ok) { setProblem(d.error ?? 'The screen could not load. It will try again.'); return }
        setProblem('')
        if (d.bizName) setBizName(d.bizName)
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

  return (
    <div style={{ minHeight: '100vh', background: '#0f1a26', fontFamily: "'Manrope',system-ui,sans-serif", padding: 0, userSelect: 'none' }}>
      {/* Header */}
      <div style={{ background: '#162030', padding: '18px clamp(14px, 3vw, 32px)', gap: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '2px solid rgba(127,184,151,0.2)' }}>
        <span style={{ fontSize: 28, fontWeight: 900, color: '#7FB897' }}>{bizName}</span>
        <span style={{ fontSize: 22, fontWeight: 700, color: 'rgba(255,255,255,0.5)', fontVariantNumeric: 'tabular-nums' }}>{now}</span>
      </div>

      {problem && <p role="alert" style={{ margin: 0, padding: '10px 32px', background: '#7c2d12', color: '#fff', fontSize: 18, fontWeight: 700 }}>{problem}</p>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', height: 'calc(100vh - 74px)' }}>
        {/* Preparing column */}
        <div style={{ padding: 'clamp(12px, 2.5vw, 24px)', minWidth: 0, borderRight: '2px solid rgba(255,255,255,0.07)' }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#F59E0B', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 12, height: 12, borderRadius: '50%', background: '#F59E0B', display: 'inline-block', animation: 'pulse 1.5s infinite' }} />
            Preparing
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {preparing.length === 0
              ? <p style={{ color: 'rgba(255,255,255,0.55)', fontSize: 18, textAlign: 'center', marginTop: 48 }}>Nothing being made right now</p>
              : preparing.map(o => (
                <div key={o.id} style={{ background: 'rgba(245,158,11,0.08)', border: '2px solid rgba(245,158,11,0.3)', borderRadius: 16, padding: 'clamp(10px, 2vw, 18px) clamp(10px, 2vw, 24px)' }}>
                  <div style={{ fontSize: 'clamp(20px, 4vw, 36px)', overflowWrap: 'anywhere', fontWeight: 900, color: '#F59E0B', letterSpacing: '-0.02em' }}>{o.order_number}</div>
                  <div style={{ fontSize: 18, color: 'rgba(255,255,255,0.7)', marginTop: 4 }}>{o.customer_name}</div>
                </div>
              ))
            }
          </div>
        </div>

        {/* Ready column */}
        <div style={{ padding: 'clamp(12px, 2.5vw, 24px)', minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#7FB897', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 12, height: 12, borderRadius: '50%', background: '#7FB897', display: 'inline-block' }} />
            Ready for collection
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {ready.length === 0
              ? <p style={{ color: 'rgba(255,255,255,0.55)', fontSize: 18, textAlign: 'center', marginTop: 48 }}>Nothing ready yet</p>
              : ready.map(o => (
                <div key={o.id} style={{ background: 'rgba(127,184,151,0.1)', border: '2px solid rgba(127,184,151,0.4)', borderRadius: 16, padding: 'clamp(10px, 2vw, 18px) clamp(10px, 2vw, 24px)', boxShadow: '0 0 24px rgba(127,184,151,0.15)' }}>
                  <div style={{ fontSize: 'clamp(20px, 4vw, 36px)', overflowWrap: 'anywhere', fontWeight: 900, color: '#7FB897', letterSpacing: '-0.02em' }}>{o.order_number}</div>
                  <div style={{ fontSize: 18, color: '#e8f4f8', marginTop: 4, fontWeight: 700 }}>{o.customer_name} ✓</div>
                </div>
              ))
            }
          </div>
        </div>
      </div>
    </div>
  )
}