/** TEAM-3 — the handbook, stored. Server only: agent_settings is readable by the owner's login alone, so staff see it through their own route. */
import { createHash } from 'node:crypto'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { normaliseHandbook as shape, type Handbook } from './handbook'

/** The fingerprint of a page's words. Spaces at the ends do not count. */
export const print = (title: string, body: string) => createHash('sha256').update(title.trim() + '\n' + body.trim()).digest('hex')
// Worked out fresh each time, so pages written before fingerprints were kept have one too.
const normaliseHandbook = (raw: unknown): Handbook => { const h = shape(raw); return { ...h, pages: h.pages.map(p => ({ ...p, hash: print(p.title, p.body) })) } }
export const loadHandbook = async (bid: string): Promise<Handbook> => normaliseHandbook((await loadDoc(bid, 'team_handbook')).config)
/** `change` hands back the new handbook, or a sentence to refuse with. */
export async function changeHandbook(bid: string, change: (h: Handbook) => Handbook | string): Promise<string | null> {
  const { result } = await mutateDoc<Handbook, string>(bid, 'team_handbook', normaliseHandbook, h => { const next = change(h); return typeof next === 'string' ? { doc: h, result: next } : { doc: next, result: '' } })
  return result || null
}
