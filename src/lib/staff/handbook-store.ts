/** TEAM-3 — the handbook, stored. Server only: agent_settings is readable by the owner's login alone, so staff see it through their own route. */
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { normaliseHandbook, type Handbook } from './handbook'

export const loadHandbook = async (bid: string): Promise<Handbook> => normaliseHandbook((await loadDoc(bid, 'team_handbook')).config)
/** `change` hands back the new handbook, or a sentence to refuse with. */
export async function changeHandbook(bid: string, change: (h: Handbook) => Handbook | string): Promise<string | null> {
  const { result } = await mutateDoc<Handbook, string>(bid, 'team_handbook', normaliseHandbook, h => { const next = change(h); return typeof next === 'string' ? { doc: h, result: next } : { doc: next, result: '' } })
  return result || null
}
