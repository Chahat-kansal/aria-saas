/** PARITY-10 P3 — what the composer is in the middle of typing (pure, so it is unit-tested). */

/** The `@word` being typed at the end of the box, if any. */
export function activeMention(value: string): { start: number; query: string } | null {
  const m = value.match(/(^|\s)@([^\s@]{1,40})$/)
  if (!m) return null
  return { start: value.length - m[2].length - 1, query: m[2] }
}

/** The `/word` being typed as the whole box so far, if any. */
export function activeSlash(value: string): string | null {
  const m = value.match(/^\/([a-z0-9-]{0,40})$/i)
  return m ? m[1].toLowerCase() : null
}
