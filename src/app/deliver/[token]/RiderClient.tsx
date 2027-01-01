'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { MapPin, Navigation } from 'lucide-react'
import { saveFetch } from '@/lib/api/save-fetch'
import { HandOver } from '@/components/licence/HandOver'
import type { HandOver as Hand } from '@/lib/licence/age'
import { CX } from '@/components/cx/tokens'
import '@/components/cx/cx.css'
import { supabase } from '@/lib/supabase'

const SANS = "'Outfit', system-ui, sans-serif"
const big = { width: '100%', minHeight: 58, borderRadius: 29, border: 'none', fontFamily: SANS, fontSize: 17, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, textDecoration: 'none' } as const

/** The position goes straight to the customer's open page and is not saved anywhere. Closing this page stops it. */
export function RiderClient({ channel, order, shop, customer, address, token, items, hand: first }: { token: string; /** M222 — 18+ goods are checked at the door. */ items: unknown; hand: Hand | null; channel: string; order: string; shop: string; customer: string; address: string | null }) {
  const [hand, setHand] = useState<Hand | null>(first)
  const [sharing, setSharing] = useState(false), [arrived, setArrived] = useState(false), [problem, setProblem] = useState<string | null>(null)
  const ch = useRef<ReturnType<typeof supabase.channel> | null>(null), watch = useRef<number | null>(null), sent = useRef(0), spot = useRef<{ lat: number; lng: number } | null>(null)
  const say = useCallback((state: 'moving' | 'here' | 'stopped') => { void ch.current?.send({ type: 'broadcast', event: 'at', payload: { ...(state === 'stopped' ? {} : spot.current ?? {}), state, t: Date.now() } }) }, [])
  const stop = useCallback(() => { if (watch.current !== null) navigator.geolocation.clearWatch(watch.current); watch.current = null; setSharing(false) }, [])
  useEffect(() => {
    const c = supabase.channel(channel); ch.current = c; c.subscribe()
    return () => { if (watch.current !== null) navigator.geolocation.clearWatch(watch.current); void supabase.removeChannel(c) }
  }, [channel])
  const start = () => {
    setProblem(null); setArrived(false)
    if (!('geolocation' in navigator)) { setProblem('This phone cannot share its location here.'); return }
    watch.current = navigator.geolocation.watchPosition(p => {
      spot.current = { lat: Math.round(p.coords.latitude * 1e5) / 1e5, lng: Math.round(p.coords.longitude * 1e5) / 1e5 }
      setSharing(true)
      if (Date.now() - sent.current > 4000) { sent.current = Date.now(); say('moving') }
    }, e => { stop(); setProblem(e.code === 1 ? 'Location is switched off for this page. Allow it in your browser settings and try again.' : 'Your location could not be found. Move somewhere open and try again.') }, { enableHighAccuracy: true, maximumAge: 4000, timeout: 20000 })
  }
  return (
    <main style={{ minHeight: '100dvh', background: CX.cream, color: CX.ink, fontFamily: SANS, maxWidth: 480, margin: '0 auto', padding: '40px 20px 32px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <p style={{ margin: 0, fontSize: 15, color: CX.muted }}>{shop + ' · order ' + order}</p>
      <h1 style={{ margin: 0, fontSize: 30, lineHeight: 1.12, fontWeight: 700 }}>{'Deliver to ' + (customer || 'the customer')}</h1>
      <p style={{ margin: 0, fontSize: 19, lineHeight: 1.4 }}>{address || 'No address was given. Call the shop.'}</p>
      {address && <a className="cx-f" style={{ ...big, background: CX.white, color: CX.ink, border: '1.5px solid #d1d5db' }} href={'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(address)} target="_blank" rel="noreferrer noopener"><Navigation size={19} aria-hidden /> Directions</a>}
      <HandOver light delivery items={items} hand={hand} onSaved={setHand} save={async body => {
        const r = await saveFetch('/api/public/rider-age', { method: 'POST', inline: true, alone: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, ...body }) })
        return r.json().catch(() => ({ error: 'That was not saved. Please try again.' }))
      }} />
      <div style={{ marginTop: 'auto', display: 'grid', gap: 12 }}>
        <p role="status" style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>{problem ?? (arrived ? (customer || 'The customer') + ' has been told you are at the door. Ask the shop to mark it delivered.' : sharing ? (customer || 'The customer') + ' can see you on the map. Keep this page open.' : 'The customer sees where you are only while this page is open and sharing. Nothing is saved.')}</p>
        {!sharing && !arrived && <button className="cx-f" style={{ ...big, background: CX.lime, color: CX.ink }} onClick={start}><MapPin size={19} aria-hidden /> Start and share my location</button>}
        {sharing && <button className="cx-f" style={{ ...big, background: CX.ink, color: CX.white }} onClick={() => { say('here'); stop(); setArrived(true) }}>I am at the door</button>}
        {sharing && <button className="cx-f" style={{ ...big, background: 'none', color: CX.ink, fontWeight: 500, minHeight: 46 }} onClick={() => { say('stopped'); stop() }}>Stop sharing</button>}
        {arrived && <button className="cx-f" style={{ ...big, background: 'none', color: CX.ink, fontWeight: 500, minHeight: 46 }} onClick={start}>Not there yet, share again</button>}
      </div>
    </main>
  )
}
