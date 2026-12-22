/**
 * BROKEN-WRITES-1 — inventory_tasks.task_type allows count | receive | waste | expiring | cycle_count |
 * velocity | weather | temp | recall. Four kinds of task the guidance engine makes are not on that list, so
 * every one of them was refused. Each is stored under the nearest allowed type and told apart by its title,
 * which only this engine writes. taskKind() gives readers the finer name back.
 */
export type GuidanceKind = 'expiry_risk' | 'demand_dow' | 'slow_mover' | 'portioning'

const STORED: Record<GuidanceKind, 'expiring' | 'velocity' | 'waste'> = {
  expiry_risk: 'expiring', demand_dow: 'velocity', slow_mover: 'velocity', portioning: 'waste',
}
const TITLE: Record<GuidanceKind, RegExp> = {
  expiry_risk: /^Review expiring stock · /,
  demand_dow: /^Stock check — .* peak\)$/,
  slow_mover: /^Review dead stock — /,
  portioning: /: check portioning$/,
}

/** The task_type to store for a guidance task. */
export function storedTaskType(kind: GuidanceKind): string {
  return STORED[kind]
}

/** What a stored task really is. */
export function taskKind(t: { task_type?: string | null; title?: string | null }): string {
  for (const kind of Object.keys(STORED) as GuidanceKind[]) {
    if (t.task_type === STORED[kind] && TITLE[kind].test(String(t.title ?? ''))) return kind
  }
  return String(t.task_type ?? '')
}
