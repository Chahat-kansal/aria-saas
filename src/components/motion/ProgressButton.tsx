'use client'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ensureMotionStyles } from './motion-css'
import { settle, type ProgressPhase } from './motion-core'

/**
 * MICRO-10 · 06 BUTTON → PROGRESS — the button you pressed becomes the progress indicator: it
 * narrows to a spinner (or a bar if you pass `progress`), then shows ✓ or ✕ for a moment and goes
 * back to its label. `onRun` returning `false` or throwing is a failure; anything else is success.
 * It cannot be pressed twice while working. Reduced motion: same states, no morph.
 */
export interface ProgressButtonProps {
  onRun: () => Promise<unknown>
  children: ReactNode
  workingLabel?: string
  successLabel?: string
  errorLabel?: string
  /** 0..1 when the work can report progress; omitted → indeterminate spinner. */
  progress?: number
  disabled?: boolean
  className?: string
  style?: CSSProperties
  title?: string
  'aria-label'?: string
}

export function ProgressButton({ onRun, children, workingLabel = 'Working…', successLabel = 'Done', errorLabel = 'Didn’t work', progress, disabled, className, style, ...rest }: ProgressButtonProps) {
  const [phase, setPhase] = useState<ProgressPhase>('idle')
  const alive = useRef(true)
  useEffect(() => { ensureMotionStyles(); alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    if (phase !== 'success' && phase !== 'error') return
    const t = setTimeout(() => { if (alive.current) setPhase('idle') }, 1600)
    return () => clearTimeout(t)
  }, [phase])

  async function run() {
    if (phase === 'working' || disabled) return
    setPhase('working')
    const r = await settle(onRun)
    if (alive.current) setPhase(r)
  }
  const pct = progress != null ? Math.round(Math.max(0, Math.min(1, progress)) * 100) + '%' : undefined
  return (
    <button
      type="button"
      {...rest}
      className={'mx-prog mx-focus' + (className ? ' ' + className : '')}
      style={{ ...style, ...(pct ? { ['--mx-p' as string]: pct } : {}) }}
      data-phase={phase}
      disabled={disabled || phase === 'working'}
      aria-busy={phase === 'working' || undefined}
      onClick={() => void run()}
    >
      {phase === 'working' && <><span className="mx-prog-spin" aria-hidden="true" /><span>{workingLabel}</span>{pct && <span className="mx-prog-bar" aria-hidden="true" />}</>}
      {phase === 'success' && <><span className="mx-prog-icon" aria-hidden="true">✓</span><span>{successLabel}</span></>}
      {phase === 'error' && <><span className="mx-prog-icon" aria-hidden="true">✕</span><span>{errorLabel}</span></>}
      {phase === 'idle' && children}
      <span role="status" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
        {phase === 'working' ? workingLabel : phase === 'success' ? successLabel : phase === 'error' ? errorLabel : ''}
      </span>
    </button>
  )
}
export default ProgressButton
