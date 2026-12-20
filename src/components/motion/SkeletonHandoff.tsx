'use client'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { ensureMotionStyles } from './motion-css'
import { prefersReducedMotion } from './motion-core'

/**
 * MICRO-10 · 05 SKELETON HANDOFF — the placeholder and the real content share ONE grid cell, so
 * when the data lands the skeleton fades out exactly where the content fades in: no jump, no
 * reflow while they cross. The cell is as tall as the taller of the two during the ~280 ms
 * crossfade, then the skeleton is removed. Reduced motion: an instant swap.
 *
 *   <SkeletonHandoff loading={loading} skeleton={<SkeletonLines n={3} />}>{content}</SkeletonHandoff>
 */
export function SkeletonHandoff({ loading, skeleton, children, className, style }: {
  loading: boolean
  skeleton: ReactNode
  children?: ReactNode
  className?: string
  style?: CSSProperties
}) {
  // 'skel' → only the skeleton; 'cross' → both, skeleton fading; 'done' → only the content.
  const [phase, setPhase] = useState<'skel' | 'cross' | 'done'>(loading ? 'skel' : 'done')
  useEffect(() => { ensureMotionStyles() }, [])
  useEffect(() => {
    if (loading) { setPhase('skel'); return }
    if (prefersReducedMotion()) { setPhase('done'); return }
    setPhase(p => (p === 'skel' ? 'cross' : p))
    const t = setTimeout(() => setPhase('done'), 300)
    return () => clearTimeout(t)
  }, [loading])
  const showSkel = phase !== 'done'
  return (
    <div className={'mx-handoff' + (className ? ' ' + className : '')} style={style} aria-busy={loading || undefined}>
      {showSkel && <div className={'mx-layer' + (phase === 'cross' ? ' mx-out' : '')} aria-hidden="true">{skeleton}</div>}
      {!loading && <div className="mx-layer" data-mx-content="">{children}</div>}
    </div>
  )
}

/** A few shimmering text lines — the default skeleton for a paragraph-shaped answer. */
export function SkeletonLines({ n = 3, widths = ['92%', '78%', '60%', '85%', '70%'] }: { n?: number; widths?: string[] }) {
  return (
    <span style={{ display: 'block' }} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => <span key={i} className="mx-skel mx-skel-line" style={{ width: widths[i % widths.length] }} />)}
    </span>
  )
}
export default SkeletonHandoff
