/**
 * PARITY-2A PHASE 3 — REGENERATE ANY ANSWER AND KEEP EVERY VERSION (‹ 1/2 ›). The pure half.
 *
 * Generic over the surface's own turn type, so the default Ask surface's `Turn` is used as-is and the
 * rules below are testable without React. The surface does the I/O; this decides the shapes.
 */

export interface VersionedTurn {
  role: 'user' | 'aria'
  text: string
  streaming?: boolean
  alts?: Array<{ answer: VersionedTurn; tail: VersionedTurn[] }>
  showAlt?: number | null
}

export interface RegeneratePlan<T extends VersionedTurn> {
  /** The question to ask again. */
  question: string
  /** The turns to keep on screen before `ask()` re-adds the question. */
  keep: T[]
  /** How the turn joins the stored thread: the server's own branch modes. */
  branch: { regenerate: true } | { editLiveIndex: number }
  /** Every earlier version, oldest first, ending with the answer being replaced and what followed it. */
  alts: Array<{ answer: T; tail: T[] }>
}

/**
 * Null when answer `i` cannot be asked again: not a settled Aria answer, or not directly preceded by
 * the owner's question (a system note — "Action cancelled", an upload summary — has no question).
 */
export function planRegenerate<T extends VersionedTurn>(turns: T[], i: number): RegeneratePlan<T> | null {
  const old = turns[i]
  const q = turns[i - 1]
  if (!old || old.role !== 'aria' || old.streaming || !q || q.role !== 'user') return null
  const { alts: prior, showAlt: _shown, ...answer } = old
  void _shown
  return {
    question: q.text,
    // the question itself is NOT kept: ask() appends it again (keeping it showed it twice)
    keep: turns.slice(0, i - 1),
    branch: i === turns.length - 1 ? { regenerate: true } : { editLiveIndex: i - 1 },
    alts: [
      ...((prior ?? []) as Array<{ answer: T; tail: T[] }>),
      { answer: { ...answer, streaming: false } as T, tail: turns.slice(i + 1) },
    ],
  }
}

/**
 * What is on screen: the turns, except that an answer showing an older version shows that version and
 * the turns that followed it on its branch — read-only — instead of what follows now.
 */
export function visibleTurns<T extends VersionedTurn>(turns: T[]): Array<{ t: T; i: number; readOnly: boolean }> {
  const out: Array<{ t: T; i: number; readOnly: boolean }> = []
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i]!
    const alt = t.role === 'aria' && t.alts && t.showAlt != null ? t.alts[t.showAlt] : undefined
    if (alt) {
      out.push({ t: { ...(alt.answer as T), alts: t.alts, showAlt: t.showAlt }, i, readOnly: true })
      for (const x of alt.tail) out.push({ t: x as T, i: -1, readOnly: true })
      break
    }
    out.push({ t, i, readOnly: false })
  }
  return out
}

/** The switcher's numbers: position (1-based) and count, the latest being the last position. */
export function versionPosition(t: Pick<VersionedTurn, 'alts' | 'showAlt'>): { pos: number; n: number } | null {
  if (!t.alts || t.alts.length === 0) return null
  const n = t.alts.length + 1
  return { pos: t.showAlt != null ? t.showAlt + 1 : n, n }
}
