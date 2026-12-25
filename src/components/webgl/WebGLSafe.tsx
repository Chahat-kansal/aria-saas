'use client'
// MOBILE-CHECK-1 — wraps every three.js <Canvas>. No WebGL, or a renderer that throws while
// starting, shows `fallback` instead of crashing the page (see src/lib/webgl/webgl-support.ts).
import { Component, useEffect, useState, type ReactNode } from 'react'
import { canUseWebGL } from '@/lib/webgl/webgl-support'

class CanvasBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: unknown) {
    console.warn('[WebGLSafe] 3D view failed, showing fallback:', error instanceof Error ? error.message : error)
  }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

export function WebGLSafe({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
  // null = not checked yet (first client render) — render nothing rather than risk the throw.
  const [ok, setOk] = useState<boolean | null>(null)
  useEffect(() => { setOk(canUseWebGL()) }, [])
  if (ok === null) return null
  if (!ok) return <>{fallback}</>
  return <CanvasBoundary fallback={fallback}>{children}</CanvasBoundary>
}

/** The locked orb-mode fallback for the Aria avatar: a calm sage orb with a slow breath. */
export function AriaOrbFallback() {
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }} aria-label="Aria">
      <div
        style={{
          width: '42%', aspectRatio: '1 / 1', borderRadius: '50%',
          background: 'radial-gradient(circle at 35% 30%, #CFE6D8 0%, #7FB897 45%, #2D5240 100%)',
          boxShadow: '0 0 40px rgba(127,184,151,0.35)',
          animation: 'ariaOrbBreath 3.2s ease-in-out infinite',
        }}
      />
      <style dangerouslySetInnerHTML={{ __html: `@keyframes ariaOrbBreath{0%,100%{transform:scale(1)}50%{transform:scale(1.05)}}@media (prefers-reduced-motion: reduce){[aria-label="Aria"]>div{animation:none!important}}` }} />
    </div>
  )
}
