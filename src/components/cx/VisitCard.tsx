'use client'
/** CX-APP-2 — the card made of your own visits, with a scratch panel when it is full. What is under it is already yours. */
import { useCallback, useEffect, useRef, useState } from 'react'
import './cx.css'
import { CX } from './tokens'
import { Gift } from 'lucide-react'
import { saveFetch } from '@/lib/api/save-fetch'
import type { CardView } from '@/lib/cx/visit-card-store'

const { ink: INK, lime: ACCENT, cream: CREAM, white: WHITE, display: FD, body: FB } = CX
interface Reward { label: string; points: number; image_url: string | null }

/** The panel. The reward is fetched on the first touch, and only then drawn underneath, so nothing hides in the page. */
function Scratch({ onOpen, reward, busy }: { onOpen: () => void; reward: Reward | null; busy: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), last = useRef<[number, number] | null>(null), strokes = useRef(0)
  const [gone, setGone] = useState(false)
  useEffect(() => {
    const c = ref.current, g = c?.getContext('2d')
    if (!c || !g) return
    const r = c.getBoundingClientRect(), k = Math.min(2, devicePixelRatio || 1)
    c.width = r.width * k; c.height = r.height * k; g.scale(k, k)
    const f = g.createLinearGradient(0, 0, r.width, r.height)
    f.addColorStop(0, '#e9ff6b'); f.addColorStop(0.5, '#c9e63a'); f.addColorStop(1, '#eaff7c'); g.fillStyle = f; g.fillRect(0, 0, r.width, r.height)
    g.strokeStyle = 'rgba(10,10,10,0.08)'; g.lineWidth = 1.5
    for (let x = -r.height; x < r.width; x += 13) { g.beginPath(); g.moveTo(x, r.height); g.lineTo(x + r.height, 0); g.stroke() }
    g.fillStyle = INK; g.textAlign = 'center'; g.font = 'italic 500 27px Cormorant, Georgia, serif'; g.fillText('Your card is full', r.width / 2, r.height / 2 - 4)
    g.font = '500 14px Outfit, system-ui, sans-serif'; g.fillText('Rub here to see your reward', r.width / 2, r.height / 2 + 22)
  }, [])
  const rub = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = ref.current, g = c?.getContext('2d')
    if (!c || !g || !(e.buttons || e.pointerType === 'touch')) return
    onOpen()
    const r = c.getBoundingClientRect(), p: [number, number] = [e.clientX - r.left, e.clientY - r.top], from = last.current ?? p
    g.globalCompositeOperation = 'destination-out'; g.lineWidth = 44; g.lineCap = 'round'; g.strokeStyle = '#000'
    g.beginPath(); g.moveTo(from[0], from[1]); g.lineTo(p[0] + 0.1, p[1]); g.stroke()
    strokes.current += Math.hypot(p[0] - from[0], p[1] - from[1]); last.current = p
    if (strokes.current > r.width * 2.6) setGone(true)
  }
  return (
    <div style={{ position: 'relative', height: 132, borderRadius: 18, overflow: 'hidden', background: WHITE }}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', gap: 14, padding: '0 18px', color: INK, fontFamily: FB }} aria-live="polite">
        {reward ? <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {reward.image_url ? <img src={reward.image_url} alt="" style={{ width: 88, height: 88, objectFit: 'contain' }} /> : <Gift size={44} aria-hidden />}
          <span><b style={{ display: 'block', fontFamily: FD, fontStyle: 'italic', fontWeight: 600, fontSize: 26, lineHeight: 1.05 }}>{reward.label}</b><span style={{ fontSize: 13 }}>{reward.points + ' points added, enough for it'}</span></span>
        </> : <span style={{ fontSize: 14, width: '100%', textAlign: 'center' }}>{busy ? 'Opening…' : ''}</span>}
      </div>
      <canvas aria-hidden ref={ref} onPointerDown={e => { last.current = null; rub(e) }} onPointerMove={rub} onPointerUp={() => { last.current = null }} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', touchAction: 'none', cursor: 'grab', opacity: gone && reward ? 0 : 1, pointerEvents: gone && reward ? 'none' : 'auto', transition: 'opacity 350ms' }} />
    </div>
  )
}

export function VisitCard({ slug, initial, shop }: { slug: string; initial: CardView; shop: string }) {
  const [card, setCard] = useState(initial), [next, setNext] = useState<CardView | null>(null)
  const [reward, setReward] = useState<Reward | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null)
  const asked = useRef(false)
  const open = useCallback(async () => {
    if (asked.current) return
    asked.current = true; setBusy(true); setError(null)
    const res = await saveFetch('/api/public/cx/' + slug + '/card', { method: 'POST', inline: true, alone: true })
    const d = await res.json().catch(() => null) as { reward?: Reward; card?: CardView | null; error?: string } | null
    setBusy(false)
    if (!res.ok || !d?.reward) { asked.current = false; setError(d?.error ?? 'That did not go through. Please try again.'); return }
    setReward(d.reward); setNext(d.card ?? null)
  }, [slug])
  const full = card.waiting > 0, left = card.every - card.slots.length, cols = Math.min(5, card.every)
  return (
    <section style={{ ['--cx-ring' as never]: ACCENT, background: INK, color: WHITE, borderRadius: 26, padding: 18, fontFamily: FB }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
        <h2 style={{ margin: 0, fontFamily: FD, fontStyle: 'italic', fontWeight: 500, fontSize: 26 }}>Your card at {shop}</h2>
        <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.75)', flexShrink: 0 }}>{Math.min(card.slots.length, card.every)} of {card.every}</span>
      </div>
      <p style={{ margin: '4px 0 14px', fontSize: 14, color: 'rgba(255,255,255,0.82)' }}>{full ? 'Made of what you had. The reward under the panel is already yours.' : left === card.every ? 'Each visit adds a picture of what you had. A full card opens a reward.' : left === 1 ? 'One more visit and it opens.' : left + ' more visits and it opens.'}</p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(' + cols + ', minmax(0, 1fr))', gap: 8 }}>
        {Array.from({ length: card.every }, (_, i) => {
          const s = card.slots[i]
          return (
            <li key={i} aria-label={s ? 'Visit ' + (i + 1) + ': ' + s.name : 'Visit ' + (i + 1) + ', not yet'} style={{ aspectRatio: '1', borderRadius: 16, background: s ? CREAM : 'transparent', border: s ? 'none' : '1.5px dashed rgba(255,255,255,0.32)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', transform: s ? 'rotate(' + [-3, 2, -1, 3, -2][i % 5] + 'deg)' : 'none' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {s?.image_url ? <img src={s.image_url} alt="" style={{ width: '88%', height: '88%', objectFit: 'contain' }} /> : s ? <span style={{ color: INK, fontFamily: FD, fontStyle: 'italic', fontSize: 26 }}>{s.name[0]}</span> : <span style={{ fontSize: 15, color: 'rgba(255,255,255,0.6)' }}>{i + 1}</span>}
            </li>
          )
        })}
      </ul>
      {full && <div style={{ marginTop: 14 }}>
        <Scratch key={card.number} onOpen={() => void open()} reward={reward} busy={busy} />
        {!reward && <button className="cx-focus" onClick={() => void open()} disabled={busy} style={{ marginTop: 8, minHeight: 44, width: '100%', background: 'none', border: 'none', color: WHITE, fontFamily: FB, fontSize: 14, textDecoration: 'underline', cursor: 'pointer' }}>Show it without rubbing</button>}
        {reward && <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <a className="cx-focus" href={'/' + slug + '/wallet'} style={{ flex: 1, minHeight: 46, borderRadius: 23, background: ACCENT, color: INK, fontWeight: 700, fontSize: 15, textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>Show my card at the till</a>
          <button className="cx-focus" onClick={() => { if (next) setCard(next); else location.reload(); setReward(null); setNext(null); asked.current = false }} style={{ minHeight: 46, padding: '0 16px', borderRadius: 23, background: 'rgba(255,255,255,0.14)', color: WHITE, border: 'none', fontFamily: FB, fontSize: 15, cursor: 'pointer' }}>Next card</button>
        </div>}
      </div>}
      {error && <p role="alert" style={{ margin: '10px 0 0', fontSize: 14, color: '#ffb4a8' }}>{error}</p>}
    </section>
  )
}
