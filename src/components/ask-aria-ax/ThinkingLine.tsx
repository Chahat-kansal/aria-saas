'use client'
import { useEffect, useState } from 'react'

/**
 * ASK-LOOK-1 (23 Dec 2026, founder: "I don't like the way animation works when aria is getting the reply ready").
 *
 * What he saw: three shimmer bars inside a bubble that has no width of its own yet, so they collapsed to
 * three thin upright ticks with a blinking caret under them. This is one line of words with light moving
 * through it, no bubble. The words are the server's own progress label when it sends one; "Thinking" when it
 * does not, never an invented step. After 8 s it says how long it has been, so a long answer does not look stuck.
 */
export function ThinkingLine({ label }: { label?: string | null }) {
  const [secs, setSecs] = useState(0)
  useEffect(() => {
    const t0 = Date.now()
    const id = setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 1000)
    return () => clearInterval(id)
  }, [])
  const words = (label ?? '').replace(/(…|\.{3})\s*$/, '').trim() || 'Thinking'
  return (
    <span className="ax-think" role="status">
      <span key={words} className="ax-think-w">{words}</span>
      {secs >= 8 && <span className="ax-think-t" aria-hidden="true">{secs}s</span>}
    </span>
  )
}
export default ThinkingLine
