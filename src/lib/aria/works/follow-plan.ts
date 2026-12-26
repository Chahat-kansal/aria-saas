import { rehydratePlan, type RehydratedPlan, type StoredPlanRow, type StoredStepRow } from './plan-shape'

/**
 * M24 — keep a plan's card up to date while the engine carries the plan out. Reads the same list the history view reads, through the same
 * `rehydratePlan`, so a card that was followed and one that was reopened say the same thing.
 *
 * Stops when the plan is over, when nobody is looking any more, or after an hour. Stopping changes nothing about the plan itself.
 */
const EVERY_MS = 5_000
const AT_MOST = 720

export async function followPlan(
  planId: string,
  businessId: string,
  show: (now: Pick<RehydratedPlan, 'status' | 'outcomes' | 'report'>) => void,
  stillHere: () => boolean,
  io: { get: (url: string) => Promise<Response>; wait: (ms: number) => Promise<unknown> } = {
    get: url => fetch(url), wait: ms => new Promise(r => setTimeout(r, ms)),
  },
): Promise<void> {
  for (let i = 0; i < AT_MOST; i++) {
    await io.wait(EVERY_MS)
    if (!stillHere()) return
    // A look that fails is only a look: the plan is somewhere else, and there is another look in five seconds.
    const j = await io.get('/api/aria/works/plans?business_id=' + encodeURIComponent(businessId))
      .then(r => (r.ok ? r.json() : null)).catch(() => null) as { plans?: Array<{ plan: StoredPlanRow; steps: StoredStepRow[] }> } | null
    const row = j?.plans?.find(p => p.plan.id === planId)
    if (!row) continue
    if (!stillHere()) return
    const now = rehydratePlan(row.plan, row.steps)
    show(now)
    if (now.status !== 'running') return
  }
}
