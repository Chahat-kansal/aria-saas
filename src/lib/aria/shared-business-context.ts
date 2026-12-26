import { getBusinessContext } from './get-business-context'

/**
 * SPEED-2 — the business picture for remarks and summaries that several cards ask for at once. It is about 60 reads. The dashboard asked for it three times
 * in one second. Callers share one that is still being read, and one read in the last 5 minutes. Ask Aria does not use this: it reads afresh for each question.
 */
const KEEP_MS = 5 * 60_000, MOST = 50
const kept = new Map<string, { at: number; value: Promise<string> }>()

export function sharedBusinessContext(businessId: string, opts: { fresh?: boolean; now?: number } = {}): Promise<string> {
  const now = opts.now ?? Date.now()
  const had = kept.get(businessId)
  if (had && !opts.fresh && now - had.at < KEEP_MS) return had.value
  if (kept.size >= MOST) kept.delete(kept.keys().next().value as string)
  const value = getBusinessContext(businessId)
  kept.set(businessId, { at: now, value })
  value.catch(() => { if (kept.get(businessId)?.value === value) kept.delete(businessId) })   // a failed read is never kept
  return value
}
export const _clearSharedContext = () => kept.clear()
