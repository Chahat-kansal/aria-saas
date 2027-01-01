'use client'
/** CX-APP-2 — the food as ordered. Each layer is a real cut-out; "apart" lifts them off each other and names them. */
import { AnimatePresence, motion } from 'framer-motion'
// Ours, not framer's: framer's answers at once, so a phone set to reduce motion drew something else than the server and React threw the page away.
import { useReducedMotion } from '@/lib/motion'
import type { FoodLayer, FoodPicture } from '@/lib/cx/food-picture'

const FB = "var(--font-body, 'Outfit'), system-ui, sans-serif"
const FULL = 277
const SPRING = { type: 'spring' as const, stiffness: 300, damping: 32, mass: 0.8 }
const ROW = 66

/** One cut-out, centred on its own food rather than on its empty margins. */
export function CutOut({ src, bounds: b, width, flat = false, turn = 0 }: { src: string; bounds: [number, number, number, number]; width: number; flat?: boolean; turn?: number }) {
  const k = width / Math.max(b[2] - b[0], flat ? b[3] - b[1] : 0)
  return (
    <span style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, transform: (flat ? 'scaleY(0.46) ' : '') + 'rotate(' + turn + 'deg)' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" draggable={false} style={{ position: 'absolute', width: FULL * k, height: FULL * k, maxWidth: 'none', left: (-(b[0] + b[2]) / 2) * k, top: (-(b[1] + b[3]) / 2) * k, pointerEvents: 'none', userSelect: 'none' }} />
    </span>
  )
}

export const foodStageHeight = (p: FoodPicture, apart: boolean, base = 330) => (apart ? Math.max(base, p.layers.length * ROW + 70) : base)

export function LiveFood({ picture, name, apart = false, notes = {}, width, height = 330 }: { picture: FoodPicture; name: string; apart?: boolean; notes?: Record<string, string>; width: number; height?: number }) {
  const still = useReducedMotion(), t = still ? { duration: 0 } : SPRING
  const { layers, layout, kind } = picture, n = layers.length
  const H = foodStageHeight(picture, apart, height), cx = width / 2
  const lift = layers.reduce((s, l) => s + l.thick, 0)
  const U = Math.min(225, width * 0.6, (H - 60) / (lift + 0.62))
  // A short stack stands in the middle of the picture, not at its foot.
  const rest = Math.max(0, (H - 40 - U * (lift + 0.62)) / 2)
  const plate = Math.min(290, width * 0.8, H - 30), round = kind === 'breakfast' ? layers : layers.slice(1)

  const place = (l: FoodLayer, i: number): { x: number; y: number; w: number; flat: boolean; turn: number } => {
    if (apart) return { x: Math.max(76, width * 0.25), y: H - 42 - i * ((H - 84) / Math.max(1, n - 1)), w: l.flat ? 104 : 116 * Math.min(1, (l.bounds[2] - l.bounds[0]) / 164), flat: false, turn: 0 }
    if (layout === 'stack') {
      const under = layers.slice(0, i).reduce((s, x) => s + x.thick, 0)
      const bread = kind === 'toastie' && l.label === 'Toast'
      return { x: cx, y: H - 26 - rest - U * 0.3 - under * U, w: l.flat ? U * (bread ? 1.08 : kind === 'toastie' && /cheese/i.test(l.label) ? 0.7 : 0.92) : U * ((l.bounds[2] - l.bounds[0]) / 166), flat: l.flat, turn: l.flat && /cheese/i.test(l.label) ? 45 : 0 }
    }
    const cy = H / 2
    if (i === 0 && kind !== 'breakfast') return { x: cx, y: cy, w: plate * (kind === 'wrap' ? 0.96 : 0.86), flat: false, turn: 0 }
    const j = round.indexOf(l), m = round.length
    if (m === 1) return { x: cx, y: cy, w: plate * 0.5, flat: false, turn: 0 }
    const a = (-90 + (360 / m) * j) * (Math.PI / 180), r = plate * (m > 6 ? 0.3 : m > 2 ? 0.25 : 0.19), narrow = (l.bounds[2] - l.bounds[0]) < 90
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, w: plate * (m > 6 ? 0.27 : m > 4 ? 0.32 : 0.38) * (narrow ? 0.36 : 1), flat: false, turn: 0 }
  }
  return (
    <div role="img" aria-label={'Your ' + name + ': ' + layers.map(l => l.label).join(', ')} style={{ position: 'relative', width, height: H }}>
      <motion.div aria-hidden initial={false} animate={{ opacity: apart ? 0 : 1 }} transition={{ duration: 0.2 }}>
        {layout === 'stack'
          ? <div style={{ position: 'absolute', left: cx - U * 0.68, bottom: 4 + rest, width: U * 1.36, height: U * 0.4, borderRadius: '50%', background: 'radial-gradient(ellipse, rgba(0,0,0,0.38), rgba(0,0,0,0) 68%)' }} />
          : <div style={{ position: 'absolute', left: cx - plate / 2, top: H / 2 - plate / 2, width: plate, height: plate, borderRadius: '50%', background: 'radial-gradient(circle at 42% 36%, #fffdf8 0 58%, #ece5d8 74%, #fffdf8 78%, #d9d0bf 100%)', boxShadow: '0 18px 40px rgba(0,0,0,0.32)' }} />}
      </motion.div>
      <AnimatePresence initial={false}>
        {layers.map((l, i) => {
          const p = place(l, i)
          return (
            <motion.div key={l.key} initial={still ? false : { x: p.x, y: p.y - 90, opacity: 0, scale: 0.9 }} animate={{ x: p.x, y: p.y, opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.7, transition: { duration: 0.16 } }} transition={t}
              style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, zIndex: i + 1, filter: 'drop-shadow(0 3px 4px rgba(0,0,0,0.22))' }}>
              <CutOut src={l.src} bounds={l.bounds} width={p.w} flat={p.flat} turn={p.turn} />
            </motion.div>
          )
        })}
      </AnimatePresence>
      <AnimatePresence>
        {apart && layers.map((l, i) => (
          <motion.div key={l.key} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={still ? { duration: 0 } : { duration: 0.25, delay: 0.08 + i * 0.04 }}
            style={{ position: 'absolute', left: Math.max(76, width * 0.25) + 66, right: 14, top: place(l, i).y - 12, display: 'flex', gap: 10, fontFamily: FB, color: '#fff' }}>
            <span aria-hidden style={{ width: 26, height: 1.5, background: 'rgba(255,255,255,0.55)', marginTop: 11, flexShrink: 0 }} />
            <span style={{ minWidth: 0 }}><b style={{ display: 'block', fontSize: 15, lineHeight: '24px', fontWeight: 600 }}>{l.label}</b>
              {notes[l.label.toLowerCase()] && <span style={{ display: 'block', fontSize: 12, lineHeight: 1.35, opacity: 0.88 }}>{notes[l.label.toLowerCase()]}</span>}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
