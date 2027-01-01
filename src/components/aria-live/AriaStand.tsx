'use client'
import './aria-live.css'
import './assistant.css'
/** ARIA-LIVE-1 — Aria standing in one spot of a page, alive: she looks round, answers a tap, can be picked up. Her picture until she is drawn. */
import { useEffect, useRef, useState } from 'react'
import AriaFace from './AriaFace'
import type { Aria } from '@/lib/aria-live/character'

export default function AriaStand({ height = 190, line }: { height?: number; line?: string }) {
  const stage = useRef<HTMLDivElement>(null), floor = useRef<HTMLDivElement>(null), say = useRef(line), [drawn, setDrawn] = useState(false)
  useEffect(() => {
    let off = false, a: Aria | null = null, seen = 0
    const id = window.setTimeout(() => void import('@/lib/aria-live/character').then(c => {
      if (off || !stage.current || !c.can3D()) return
      const g = floor.current!; const it = a = c.createAria({ stage: stage.current, calm: true, stay: true, size: () => height / 3.7, home: () => g, ledges: () => [g], usable: () => true, start: { x: stage.current.clientWidth / 2, y: stage.current.clientHeight - 4 }, onLost: () => { it.destroy(); a = null; setDrawn(false) } })
      seen = window.setInterval(() => { if (!it.ready) return; clearInterval(seen); setDrawn(true); it.act(async () => { it.pose({ aR: 2.4, mouth: 1 }, 'happy'); if (say.current) it.say(say.current, 3200); await it.wait(1800); it.pose({}, 'open') }) }, 80)
    }).catch(() => { /* her picture stays */ }), 300)
    return () => { off = true; clearTimeout(id); clearInterval(seen); a?.destroy() }
  }, [height])
  return <div className="al-stand" style={{ height }} data-drawn={drawn || undefined}>{!drawn && <AriaFace size={height} />}<div ref={stage} className="al-stand-stage" /><div ref={floor} className="al-stand-floor" /></div>
}
