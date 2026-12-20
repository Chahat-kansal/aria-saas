'use client'
import { useEffect, useId, useRef, useState } from 'react'
import { ensureMotionStyles } from './motion-css'
import { burstPoints, prefersReducedMotion, wavePath } from './motion-core'

/**
 * MICRO-10 · 10 LIQUID HEART — a favourite that fills like a glass: liquid rises inside the heart
 * with a moving wave, and a small burst of sage dots pops when it is turned on. Turning it off
 * drains it. A real toggle button (`aria-pressed`), 44×44. Reduced motion: it is simply full or
 * empty, no wave and no burst.
 */
const HEART = 'M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.6 4.5c2.1 0 3.5 1.1 4.4 2.5.9-1.4 2.3-2.5 4.4-2.5 3.6 0 5.7 3.8 4.2 7.2C19.5 16.4 12 21 12 21z'

export function LiquidHeart({ liked, onToggle, label = 'Favourite', size = 24, disabled }: {
  liked: boolean
  onToggle: (next: boolean) => void
  label?: string
  size?: number
  disabled?: boolean
}) {
  const clip = 'mx-heart-' + useId().replace(/:/g, '')
  const [level, setLevel] = useState(liked ? 1 : 0)
  const [phase, setPhase] = useState(0)
  const [go, setGo] = useState(false)
  const first = useRef(true)
  const levelRef = useRef(level)
  levelRef.current = level
  useEffect(() => { ensureMotionStyles() }, [])
  useEffect(() => {
    const target = liked ? 1 : 0
    if (first.current || prefersReducedMotion() || typeof requestAnimationFrame === 'undefined') { first.current = false; setLevel(target); return }
    if (liked) { setGo(true); setTimeout(() => setGo(false), 600) }
    const from = levelRef.current
    const start = performance.now()
    let raf = 0
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 650)
      const e = 1 - Math.pow(1 - k, 3)
      setLevel(from + (target - from) * e)
      setPhase(t / 140)
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [liked])
  return (
    <button type="button" className={'mx-heart mx-focus' + (go ? ' mx-go' : '')} aria-pressed={liked} aria-label={label} disabled={disabled}
      onClick={() => onToggle(!liked)}>
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <defs><clipPath id={clip}><path d={HEART} /></clipPath></defs>
        <g clipPath={`url(#${clip})`}>
          <path d={wavePath(level, phase)} fill="#7FB897" />
        </g>
        <path d={HEART} fill="none" stroke="#2D5240" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
      <LiquidBurst active={go} />
    </button>
  )
}

/**
 * The burst on its own, to drop inside an existing like-style button (👍, ★) without replacing it:
 * `<button …>👍<LiquidBurst active={rating === 'up'} /></button>`. Pops when `active` turns on.
 */
export function LiquidBurst({ active, n = 6, radius = 18 }: { active: boolean; n?: number; radius?: number }) {
  const [go, setGo] = useState(false)
  const prev = useRef(active)
  useEffect(() => { ensureMotionStyles() }, [])
  useEffect(() => {
    const was = prev.current
    prev.current = active
    if (!active || was || prefersReducedMotion()) return
    setGo(true)
    const t = setTimeout(() => setGo(false), 600)
    return () => clearTimeout(t)
  }, [active])
  return (
    <span className={'mx-burst' + (go ? ' mx-go' : '')} aria-hidden="true">
      {burstPoints(n, radius).map((p, i) => <i key={i} style={{ ['--mx-x' as string]: p.x + 'px', ['--mx-y' as string]: p.y + 'px' }} />)}
    </span>
  )
}
export default LiquidHeart
