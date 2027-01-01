'use client'
/** CX-APP-2 — the drink as ordered: the cup grows with the size, fills with the milk chosen, darkens with a shot. */
import { AnimatePresence, motion } from 'framer-motion'
// Ours, not framer's: framer's answers at once, so a phone set to reduce motion drew something else than the server and React threw the page away.
import { useReducedMotion } from '@/lib/motion'
import { useId } from 'react'
import type { DrinkLook } from '@/lib/cx/drink-look'

const FB = "var(--font-body, 'Outfit'), system-ui, sans-serif"
const BOTTOM = 286, FULL = 236
const POUR = { duration: 0.45, ease: [0.22, 1, 0.36, 1] as const }

/** `fill` 0 to 1 pours the drink in; the order page uses it to show how far along an order is. */
export function LiveCup({ look, name, apart = false, notes = {}, fill = 1, height = 310, light = true, pour = false, sealed = null }: {
  look: DrinkLook; name: string; apart?: boolean; notes?: Record<string, string>; fill?: number; height?: number; light?: boolean
  /** Pour it in, layer by layer, when it opens and whenever the order changes. */
  pour?: boolean
  /** Ordered: the finished takeaway cup, in this colour and with the shop's own name. */
  sealed?: { colour: string; shop: string } | null
}) {
  const still = useReducedMotion(), uid = useId().replace(/:/g, '')
  const t = still ? { duration: 0 } : POUR
  const gap = apart ? 16 : 0, squeeze = apart ? 0.8 : 1
  let y = BOTTOM
  const bands = look.layers.map(l => { const h = Math.max(6, l.h * FULL * squeeze * fill); y -= h; const top = y; y -= gap; return { ...l, y: top, h } })
  const surface = bands.length ? bands[bands.length - 1]!.y : BOTTOM
  const line = light ? 'rgba(255,255,255,0.55)' : 'rgba(10,10,10,0.35)', ink = light ? '#fff' : '#0a0a0a'
  const showTop = fill > 0.85
  const wet = pour && !still && !apart, each = 0.42
  const order = look.layers.map(l => l.label + l.colour + l.h).join('|') + look.scale
  const after = wet ? bands.length * each : 0
  return (
    <div style={{ position: 'relative', height, width: '100%' }}>
      <motion.div initial={false} animate={{ scale: (look.scale * height) / 310, x: apart ? '-26%' : '0%' }} transition={t}
        style={{ position: 'absolute', left: 'calc(50% - 130px)', bottom: 0, width: 260, height: 310, transformOrigin: '50% 100%' }}>
        <svg viewBox="0 0 260 310" width={260} height={310} role="img" aria-label={name + ': ' + look.layers.map(l => l.label).join(', ') + (look.ice ? ', over ice' : '')} style={{ display: 'block', overflow: 'visible' }}>
          <defs>
            <clipPath id={'c' + uid}><path d="M50 30 L210 30 L190 276 Q188 290 174 290 L86 290 Q72 290 70 276 Z" /></clipPath>
            {bands.map((b, i) => i > 0 && <linearGradient key={b.key} id={'m' + b.key + uid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={bands[i - 1]!.colour} stopOpacity="0" style={{ transition: 'stop-color 400ms' }} /><stop offset="1" stopColor={bands[i - 1]!.colour} style={{ transition: 'stop-color 400ms' }} /></linearGradient>)}
            <linearGradient id={'s' + uid} x1="0" x2="1"><stop offset="0" stopColor="#fff" stopOpacity=".34" /><stop offset=".16" stopColor="#fff" stopOpacity=".05" /><stop offset=".8" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".22" /></linearGradient>
          </defs>
          <ellipse cx="130" cy="294" rx="86" ry="10" fill="rgba(0,0,0,0.28)" />
          <path d="M50 30 L210 30 L190 276 Q188 290 174 290 L86 290 Q72 290 70 276 Z" fill="rgba(255,255,255,0.13)" />
          {look.straw && <motion.g initial={false} animate={{ opacity: apart ? 0 : 1 }}><path d="M150 262 L178 -8" stroke="#d9f54e" strokeWidth="10" strokeLinecap="round" /><path d="M147.5 262 L175.5 -8" stroke="rgba(255,255,255,0.5)" strokeWidth="2.5" strokeLinecap="round" /></motion.g>}
          <g clipPath={'url(#c' + uid + ')'}>
            <AnimatePresence initial={wet}>
              {bands.map((b, i) => (
                <motion.g key={(wet ? order : '') + b.key} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} transition={wet ? { duration: 0.01, delay: i * each } : t}>
                  {wet && <motion.path d={'M130 -30 L130 ' + (b.y + b.h)} stroke={b.colour} strokeWidth={b.key === 'milk' || b.key === 'body' ? 9 : 5} strokeLinecap="round" fill="none" initial={{ opacity: 0, pathLength: 0 }} animate={{ opacity: [0, 1, 1, 0], pathLength: [0, 1, 1, 1] }} transition={{ duration: each + 0.1, times: [0, 0.25, 0.8, 1], delay: i * each }} />}
                  <motion.rect x="40" width="180" initial={wet ? { attrY: b.y + b.h, height: 0, fill: b.colour } : false} animate={{ attrY: b.y, height: b.h + (apart ? 0 : 1), fill: b.colour }} transition={wet ? { duration: each, delay: i * each + 0.08, ease: 'linear' } : t} />
                  {/* Where two pours meet they mix. */}
                  {!apart && i > 0 && <motion.rect x="40" width="180" fill={'url(#m' + b.key + uid + ')'} initial={wet ? { attrY: b.y + b.h - Math.min(b.h, 62), height: Math.min(b.h, 62) + 2, opacity: 0 } : false} animate={{ attrY: b.y + b.h - Math.min(b.h, 62), height: Math.min(b.h, 62) + 2, opacity: 1 }} transition={wet ? { duration: 0.3, delay: (i + 1) * each } : t} />}
                </motion.g>
              ))}
            </AnimatePresence>
            {look.foam && showTop && <motion.g key={'foam' + (wet ? order : '')} initial={wet ? { y: surface, opacity: 0 } : false} animate={{ y: surface, opacity: 1 }} transition={wet ? { duration: 0.25, delay: after } : t}>
              <path d="M36 2 Q70 -20 104 -8 Q136 -22 164 -9 Q196 -18 226 2 L226 14 Q130 26 36 14 Z" fill={look.foam} />
              {look.dust && <g fill={look.dust} opacity=".75">{[[92, -4], [106, 1], [122, -7], [138, -1], [152, -6], [164, 2], [116, 6], [146, 7], [78, 2], [178, -2]].map(([x, z]) => <circle key={x} cx={x} cy={z} r="2.1" />)}</g>}
            </motion.g>}
            {look.ice && showTop && !apart && <motion.g key={'ice' + (wet ? order : '')} initial={wet ? { y: surface - 60, opacity: 0 } : false} animate={{ y: surface, opacity: 1 }} transition={wet ? { duration: 0.35, delay: after, ease: [0.22, 1, 0.36, 1] } : t}>
              {[[74, 6, -14], [112, -6, 12], [150, 8, -8], [90, 46, 18], [136, 42, -20]].map(([x, z, r]) => (
                <g key={x + '-' + z} transform={'translate(' + x + ' ' + z + ') rotate(' + r + ' 18 18)'}><rect width="38" height="36" rx="9" fill="rgba(255,255,255,0.34)" stroke="rgba(255,255,255,0.75)" strokeWidth="1.8" /><path d="M8 11 Q9 7 15 7" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" opacity=".9" /></g>
              ))}
            </motion.g>}
            <rect x="40" y="20" width="180" height="280" fill={'url(#s' + uid + ')'} />
          </g>
          <path d="M50 30 L70 276 Q72 290 86 290 L174 290 Q188 290 190 276 L210 30" fill="none" stroke={light ? 'rgba(255,255,255,0.7)' : 'rgba(10,10,10,0.24)'} strokeWidth="2.5" strokeLinecap="round" />
          <ellipse cx="130" cy="30" rx="80" ry="7" fill="none" stroke={light ? 'rgba(255,255,255,0.6)' : 'rgba(10,10,10,0.2)'} strokeWidth="2" />
          {look.steam && showTop && !apart && !still && !sealed && <g stroke="rgba(255,255,255,0.6)" strokeWidth="5" strokeLinecap="round" fill="none">
            {[104, 130, 156].map((x, i) => <motion.path key={x} d={'M' + x + ' 14 q-9 -14 0 -26 t0 -26'} initial={{ opacity: 0, y: 8 }} animate={{ opacity: [0, 0.7, 0], y: [8, -8, -22] }} transition={{ duration: 3.2, delay: i * 0.7, repeat: 4, ease: 'easeInOut' }} />)}
          </g>}
          {/* The stream above the rim, outside the glass. */}
          {wet && bands.map((b, i) => <motion.path key={order + 's' + b.key} d="M130 -46 L130 34" stroke={b.colour} strokeWidth={b.key === 'milk' || b.key === 'body' ? 9 : 5} strokeLinecap="round" fill="none" initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }} transition={{ duration: each + 0.05, times: [0, 0.15, 0.85, 1], delay: i * each }} />)}
          <AnimatePresence>
            {sealed && !apart && <motion.g key="cup" initial={still ? false : { opacity: 0, y: 26 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.15 } }} transition={t}>
              <path d="M50 34 L210 34 L190 276 Q188 290 174 290 L86 290 Q72 290 70 276 Z" fill={sealed.colour} />
              <path d="M58 128 L202 128 L195 212 L65 212 Z" fill="#0a0a0a" opacity=".16" />
              <path d="M50 34 L210 34 L190 276 Q188 290 174 290 L86 290 Q72 290 70 276 Z" fill={'url(#s' + uid + ')'} />
              <text x="130" y="178" textAnchor="middle" fill="#fff" style={{ fontFamily: "var(--font-display, 'Cormorant'), Georgia, serif" }} fontStyle="italic" fontSize={sealed.shop.length > 12 ? 22 : 30} fontWeight="600" textLength={sealed.shop.length > 14 ? 124 : undefined} lengthAdjust="spacingAndGlyphs">{sealed.shop.slice(0, 24)}</text>
              <motion.g initial={still ? false : { y: -46, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={still ? { duration: 0 } : { duration: 0.3, delay: 0.22, ease: [0.22, 1, 0.36, 1] }}>
                <path d="M62 8 Q64 0 74 0 L186 0 Q196 0 198 8 L202 22 L58 22 Z" fill="#fffdf8" /><rect x="42" y="20" width="176" height="20" rx="8" fill="#fffdf8" /><path d="M42 32 H218" stroke="rgba(0,0,0,0.12)" strokeWidth="2" /><ellipse cx="160" cy="9" rx="10" ry="3" fill="rgba(0,0,0,0.45)" />
              </motion.g>
            </motion.g>}
          </AnimatePresence>
        </svg>
      </motion.div>
      <AnimatePresence>
        {apart && bands.map((b, i) => {
          const k = (look.scale * height) / 310, mid = height - (310 - (b.y + b.h / 2)) * k
          return (
            <motion.div key={b.key} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={still ? { duration: 0 } : { duration: 0.25, delay: 0.1 + i * 0.06 }}
              style={{ position: 'absolute', left: '56%', right: 14, top: mid - 11, display: 'flex', gap: 8, fontFamily: FB, color: ink }}>
              <span aria-hidden style={{ width: 22, height: 1.5, background: line, marginTop: 10, flexShrink: 0 }} />
              <span style={{ minWidth: 0 }}><b style={{ display: 'block', fontSize: 14, lineHeight: '22px', fontWeight: 600 }}>{b.label}</b>
                {notes[b.label.toLowerCase()] && <span style={{ display: 'block', fontSize: 12, lineHeight: 1.35, opacity: 0.88 }}>{notes[b.label.toLowerCase()]}</span>}</span>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
