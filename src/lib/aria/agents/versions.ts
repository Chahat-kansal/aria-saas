/**
 * M46 — what an agent was set to, each time it was changed, so the owner can go back. Kept in aria_user_tasks.spec (jsonb), newest last.
 * Going back never rubs out history: it adds a new version that copies the old one. Pure.
 */
export interface AgentSettings { title: string; task_prompt: string; schedule: string; cap_cents: number | null }
export interface AgentVersion extends AgentSettings { v: number; at: string; by: string; what: string }
export interface AgentRow { title: string; task_prompt: string; schedule: string | null; created_at?: string | null; spec: Record<string, unknown> | null }

export const KEEP_VERSIONS = 20
/** US$0.10 to US$500 a month. Anything else is refused, never rounded. */
export const validAgentCap = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 10 && v <= 50_000
export const capOf = (spec: Record<string, unknown> | null): number | null => (validAgentCap(spec?.cap_cents) ? spec!.cap_cents as number : null)

export function settingsOf(r: AgentRow): AgentSettings {
  return { title: r.title, task_prompt: r.task_prompt, schedule: r.schedule ?? '', cap_cents: capOf(r.spec) }
}

export function versionsOf(r: AgentRow): AgentVersion[] {
  const kept = Array.isArray(r.spec?.versions) ? (r.spec!.versions as AgentVersion[]).filter(x => x && typeof x.v === 'number' && typeof x.schedule === 'string') : []
  return kept.length ? kept : [{ v: 1, at: r.created_at ?? '', by: 'owner', what: 'Set up', ...settingsOf(r) }]
}

/** The row to save for a change, or null when nothing would change. */
export function changeAgent(r: AgentRow, change: Partial<AgentSettings>, by: string, what: string, now: Date): (Omit<AgentSettings, 'cap_cents'> & { spec: Record<string, unknown> }) | null {
  const before = settingsOf(r), after = { ...before, ...change }
  if ((Object.keys(after) as Array<keyof AgentSettings>).every(k => after[k] === before[k])) return null
  const list = versionsOf(r)
  const { cap_cents, ...columns } = after
  const spec: Record<string, unknown> = { ...(r.spec ?? {}), versions: [...list, { v: list[list.length - 1].v + 1, at: now.toISOString(), by, what: what.slice(0, 160), ...after }].slice(-KEEP_VERSIONS) }
  // What an earlier start had seen says nothing about the new one.
  if (after.schedule !== before.schedule) { delete spec.event_state; delete spec.started_by }
  if (cap_cents === null) delete spec.cap_cents; else spec.cap_cents = cap_cents
  return { ...columns, spec }
}

export function goBack(r: AgentRow, v: number, by: string, now: Date) {
  const old = versionsOf(r).find(x => x.v === v)
  if (!old) return null
  return changeAgent(r, { title: old.title, task_prompt: old.task_prompt, schedule: old.schedule, cap_cents: old.cap_cents }, by, 'Went back to version ' + v, now)
}
