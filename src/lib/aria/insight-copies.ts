/**
 * APPROVE-FIX-1 — one idea, one card, one answer.
 * Sip had 23 waiting copies of "Optimise Inventory System Configuration": approving one brought up the next, so
 * Approve looked dead. Copies fold into one card and the owner's answer covers all of them.
 */
export const insightKey = (r: { title?: string | null; source?: string | null }): string =>
  (r.source ?? '') + '|' + (r.title ?? '').toLowerCase().replace(/\s+/g, ' ').trim()

/** Newest first in, newest of each kept, with how many copies it stands for. */
export function foldInsights<T extends { title?: string | null; source?: string | null }>(rows: T[]): Array<T & { copies: number }> {
  const by = new Map<string, T & { copies: number }>()
  for (const r of rows) {
    const k = insightKey(r), have = by.get(k)
    if (have) have.copies++
    else by.set(k, { ...r, copies: 1 })
  }
  return [...by.values()]
}
