'use client'
/** CX-APP-2 — where the shop's driver is, sent phone to phone. Shown only once a driver is really sharing. */
import { useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { tilesAround } from '@/lib/cx/map-tiles'

const SANS = "'Outfit', 'Inter', system-ui, sans-serif"
const TILES = process.env.NEXT_PUBLIC_MAP_TILES || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
interface At { lat?: number; lng?: number; state: 'moving' | 'here' | 'stopped'; t: number }

export function RiderMap({ channel }: { channel: string }) {
  const [at, setAt] = useState<At | null>(null), [now, setNow] = useState(0), [wide, setWide] = useState(340)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const c = supabase.channel(channel).on('broadcast', { event: 'at' }, ({ payload }: { payload: unknown }) => {
      const p = payload as Partial<At>
      if (p.state === 'stopped') { setAt(null); return }
      if ((p.state === 'moving' || p.state === 'here') && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat!) <= 85 && Math.abs(p.lng!) <= 180) { setAt({ lat: p.lat, lng: p.lng, state: p.state, t: Date.now() }); setNow(Date.now()) }
    }).subscribe()
    const tick = setInterval(() => setNow(Date.now()), 5000)
    return () => { clearInterval(tick); void supabase.removeChannel(c) }
  }, [channel])
  useEffect(() => { if (box.current) setWide(box.current.clientWidth) }, [at === null]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!at || at.lat === undefined || at.lng === undefined) return null
  const ago = Math.round((now - at.t) / 1000), H = 220
  return (
    <section aria-label="Where your delivery is" style={{ margin: '16px 20px 0', background: '#fff', borderRadius: 24, overflow: 'hidden', boxShadow: '0 8px 28px rgba(0,0,0,.06)' }}>
      <div ref={box} style={{ position: 'relative', height: H, background: '#e8ebe4', overflow: 'hidden' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {tilesAround(at.lat, at.lng, 15, wide, H).map(t => <img key={t.x + '/' + t.y} src={TILES.replace('{z}', String(t.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y))} alt="" width={256} height={256} style={{ position: 'absolute', left: t.left, top: t.top, maxWidth: 'none' }} />)}
        <span aria-hidden style={{ position: 'absolute', left: '50%', top: '50%', width: 30, height: 30, margin: '-15px 0 0 -15px', borderRadius: 15, background: '#0a0a0a', border: '4px solid #d9f54e', boxShadow: '0 3px 12px rgba(0,0,0,0.4)' }} />
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer noopener" style={{ position: 'absolute', right: 0, bottom: 0, background: 'rgba(255,255,255,0.85)', color: '#333', fontSize: 11, padding: '2px 6px', textDecoration: 'none', fontFamily: SANS }}>© OpenStreetMap</a>
      </div>
      <p role="status" style={{ margin: 0, padding: '14px 18px', fontFamily: SANS, fontSize: 15, fontWeight: 600, color: '#0a0a0a' }}>{at.state === 'here' ? 'Your delivery is at the door' : ago < 45 ? 'Your delivery is moving' : 'Last seen ' + (ago < 90 ? 'a minute' : Math.round(ago / 60) + ' minutes') + ' ago'}</p>
    </section>
  )
}
