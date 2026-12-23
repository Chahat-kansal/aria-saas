'use client'
/** TEAM-3 — draw a signature with a finger, pen or mouse. Gives back a PNG, or null while it is empty. */
import { useEffect, useRef, useState } from 'react'

export function SignaturePad({ onChange }: { onChange: (png: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), last = useRef<{ x: number; y: number } | null>(null), [used, setUsed] = useState(false)
  useEffect(() => { const c = ref.current; if (!c) return; c.width = Math.round(c.clientWidth * 2); c.height = Math.round(c.clientHeight * 2) }, [])
  const at = (e: React.PointerEvent) => { const c = ref.current!, r = c.getBoundingClientRect(); return { x: (e.clientX - r.left) * (c.width / r.width), y: (e.clientY - r.top) * (c.height / r.height) } }
  const line = (a: { x: number; y: number }, b: { x: number; y: number }) => { const g = ref.current?.getContext('2d'); if (!g) return; g.strokeStyle = '#111'; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke() }
  const up = () => { if (!last.current) return; last.current = null; setUsed(true); onChange(ref.current?.toDataURL('image/png') ?? null) }
  return (
    <div>
      <canvas ref={ref} role="img" aria-label="Draw your signature here"
        onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); last.current = at(e); line(last.current, { x: last.current.x + 0.1, y: last.current.y }) }}
        onPointerMove={e => { if (!last.current) return; const p = at(e); line(last.current, p); last.current = p }}
        onPointerUp={up} onPointerCancel={up}
        style={{ width: '100%', height: 150, display: 'block', background: '#fff', border: '1.5px dashed #7c8c82', borderRadius: 10, touchAction: 'none', cursor: 'crosshair' }} />
      <button type="button" disabled={!used} onClick={() => { const c = ref.current; c?.getContext('2d')?.clearRect(0, 0, c.width, c.height); setUsed(false); onChange(null) }} style={{ minHeight: 44, padding: '0 12px', background: 'none', border: 'none', color: used ? '#2D5240' : '#6b776f', fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>Clear and draw again</button>
    </div>
  )
}
