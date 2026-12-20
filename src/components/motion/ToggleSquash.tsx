'use client'
import { useEffect, useRef, useState } from 'react'
import { ensureMotionStyles } from './motion-css'
import { prefersReducedMotion } from './motion-core'

/**
 * MICRO-10 · 01 TOGGLE SQUASH — a switch whose thumb stretches as it travels and lands with a small
 * overshoot. A real `role="switch"` button: Space/Enter toggle it, it announces on/off, and the hit
 * area is 44×44 even though the track is 48×28. Reduced motion: the thumb jumps, no squash.
 */
export interface ToggleSquashProps {
  checked: boolean
  onChange: (next: boolean) => void
  /** Accessible name — required unless `labelledBy` points at visible text. */
  label?: string
  labelledBy?: string
  disabled?: boolean
  id?: string
}

export function ToggleSquash({ checked, onChange, label, labelledBy, disabled, id }: ToggleSquashProps) {
  const [squash, setSquash] = useState(false)
  const first = useRef(true)
  useEffect(() => { ensureMotionStyles() }, [])
  useEffect(() => {
    if (first.current) { first.current = false; return }
    if (prefersReducedMotion()) return
    setSquash(true)
    const t = setTimeout(() => setSquash(false), 340)
    return () => clearTimeout(t)
  }, [checked])
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      disabled={disabled}
      className={'mx-toggle mx-focus' + (squash ? ' mx-squash' : '')}
      onClick={() => { if (!disabled) onChange(!checked) }}
    >
      <span className="mx-toggle-track" aria-hidden="true"><span className="mx-toggle-thumb" /></span>
    </button>
  )
}
export default ToggleSquash
