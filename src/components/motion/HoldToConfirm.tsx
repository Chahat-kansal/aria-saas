'use client'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ensureMotionStyles } from './motion-css'
import { createHoldController, prefersReducedMotion, type HoldState } from './motion-core'

/**
 * MICRO-10 · 02 HOLD TO CONFIRM — press and hold to fill the bar; let go early and nothing happens.
 *
 * It is an EXTRA deliberate step in front of an action that already has its own gate — it never
 * replaces one. Two ways through, both deliberate:
 *   • hold (pointer, or Enter/Space held down) for `duration` ms;
 *   • the accessible fallback: a short press arms it ("Tap again to confirm"), a second press within
 *     4 s confirms. A screen reader's double-tap is a short press, so this path is always open.
 * Reduced motion: no fill animation; the two-press path is the only one.
 */
export interface HoldToConfirmProps {
  onConfirm: () => void
  children: ReactNode
  /** Label while armed by a short press. */
  armedLabel?: ReactNode
  duration?: number
  disabled?: boolean
  className?: string
  style?: CSSProperties
  /** Spoken/visible hint for how to use it. */
  hint?: string
  'aria-label'?: string
}

export function HoldToConfirm({ onConfirm, children, armedLabel = 'Tap again to confirm', duration = 900, disabled, className, style, hint = 'Press and hold to confirm, or tap twice.', ...rest }: HoldToConfirmProps) {
  const [state, setState] = useState<HoldState>('idle')
  const [progress, setProgress] = useState(0)
  const confirmRef = useRef(onConfirm)
  confirmRef.current = onConfirm
  const suppressClick = useRef(false)
  const hintId = useMemo(() => 'mx-hold-' + Math.random().toString(36).slice(2, 8), [])
  const ctl = useMemo(() => createHoldController({
    duration,
    reducedMotion: prefersReducedMotion(),
    onConfirm: () => confirmRef.current(),
    onChange: (s, p) => { setState(s); setProgress(p) },
  }), [duration])
  useEffect(() => { ensureMotionStyles(); return () => ctl.dispose() }, [ctl])
  // Once confirmed, the parent's own state takes over; if it re-enables us, start fresh.
  useEffect(() => { if (!disabled && ctl.state === 'done') { const t = setTimeout(() => ctl.reset(), 1200); return () => clearTimeout(t) } }, [disabled, ctl, state])

  const isKey = (k: string) => k === 'Enter' || k === ' '
  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start' }}>
      <button
        type="button"
        {...rest}
        aria-describedby={hintId}
        disabled={disabled}
        data-state={state}
        className={'mx-hold mx-focus' + (className ? ' ' + className : '')}
        style={{ ...style, ['--mx-p' as string]: String(progress) }}
        onPointerDown={e => { if (disabled || e.button !== 0) return; e.currentTarget.setPointerCapture?.(e.pointerId); ctl.press() }}
        onPointerUp={e => {
          if (disabled) return
          suppressClick.current = true
          // Let go OUTSIDE the button = changed your mind: drop it, never confirm.
          const r = e.currentTarget.getBoundingClientRect()
          const inside = !r.width || (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)
          if (inside) ctl.release(); else ctl.cancel()
        }}
        onPointerCancel={() => ctl.cancel()}
        onLostPointerCapture={() => { if (ctl.state === 'holding') ctl.cancel() }}
        onContextMenu={e => e.preventDefault()}
        onKeyDown={e => { if (!isKey(e.key) || disabled) return; e.preventDefault(); if (!e.repeat) ctl.press() }}
        onKeyUp={e => { if (!isKey(e.key) || disabled) return; e.preventDefault(); ctl.release() }}
        onBlur={() => ctl.cancel()}
        onClick={() => {
          // A click that followed our own pointer handling is already decided.
          if (suppressClick.current) { suppressClick.current = false; return }
          if (!disabled) ctl.activate() // assistive-tech click: arm, or confirm when armed
        }}
      >
        <span className="mx-hold-fill" aria-hidden="true" />
        <span className="mx-hold-label">{state === 'armed' ? armedLabel : children}</span>
      </button>
      <span id={hintId} className="mx-hold-hint" aria-live="polite">{state === 'armed' ? 'Tap again within 4 seconds to confirm.' : hint}</span>
    </span>
  )
}
export default HoldToConfirm
