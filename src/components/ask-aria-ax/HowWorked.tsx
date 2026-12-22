'use client'
import { workedLines, type Work } from '@/lib/aria/how-worked'

/** GAPS-1 (B3) — how the answer was worked out: what was read and how long it took. Closed until asked for. */
export default function HowWorked({ work }: { work?: Work | null }) {
  if (!work) return null
  return (
    <details className="ax-how">
      <summary>How I worked it out</summary>
      <ul>{workedLines(work).map(l => <li key={l}>{l}</li>)}</ul>
    </details>
  )
}
