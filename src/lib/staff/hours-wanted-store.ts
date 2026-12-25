/** TEAM-2 — the one write for hours wanted. Server only; the caller has checked who is asking. */
import { checkWants } from './hours-wanted'
import { changeOwn } from './own-fields'

/** Saves what the person said, or what the owner settled on. The other one's words are left as they are. */
export async function saveWants(bid: string, staffId: string, by: 'person' | 'owner', raw: { min?: unknown; max?: unknown; shifts?: unknown }, now = new Date()): Promise<string | null> {
  const c = checkWants(raw, now.toISOString())
  if ('error' in c) return c.error
  return changeOwn(bid, staffId, j => ({ json: { wants: { ...(j.wants && typeof j.wants === 'object' ? j.wants : {}), [by]: c.wants } } }))
}
