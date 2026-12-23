/**
 * TEAM-3 — the shop handbook, who has read it, and papers the owner has asked for. Pure and client-safe; handbook-store.ts reads and
 * writes it (one agent_settings document, 'team_handbook', no new table).
 *
 * Reading is on the record as this version, by this person, on this date. Changing the words makes a new version, and if the owner
 * says so everyone reads it again. "Read" is not agreement to a contract: signing lives in New starters.
 */
import { DOC_TYPES } from './doc-types'

export interface Page { id: string; title: string; body: string; /** Goes up when the words change and people must read it again. */ v: number; must_read: boolean; on: boolean; updated_at: string }
export interface Ask { id: string; staff_id: string; type: string; name: string; asked_at: string; cancelled: boolean }
export interface Handbook { pages: Page[]; read: Record<string, Record<string, { v: number; at: string }>>; asks: Ask[] }
export const MOST_PAGES = 40, MOST_WORDS = 12_000
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
export function normaliseHandbook(raw: unknown): Handbook {
  const r = obj(raw)
  return { pages: Array.isArray(r.pages) ? r.pages as Page[] : [], read: obj(r.read) as Handbook['read'], asks: Array.isArray(r.asks) ? r.asks as Ask[] : [] }
}
export const askLabel = (a: Pick<Ask, 'type' | 'name'>) => (a.type !== 'other' && a.type in DOC_TYPES ? DOC_TYPES[a.type as keyof typeof DOC_TYPES] : a.name || 'a document')
/** Brought since it was asked for. Worked out from their papers each time, so nothing has to be ticked. */
export const isBrought = (a: Ask, docs: Array<{ staff_id: string; type: string; name: string; added_at?: string | null }>): boolean =>
  docs.some(d => d.staff_id === a.staff_id && d.type === a.type && (a.type !== 'other' || d.name.trim().toLowerCase() === a.name.trim().toLowerCase()) && !!d.added_at && Date.parse(d.added_at) >= Date.parse(a.asked_at))

export const hasRead = (h: Handbook, p: Page, staffId: string) => (h.read[p.id]?.[staffId]?.v ?? 0) >= p.v
/** What one person sees: pages that are on, and whether they still have to read each. */
export const pagesFor = (h: Handbook, staffId: string) => h.pages.filter(p => p.on).map(p => ({ id: p.id, title: p.title, body: p.body, v: p.v, updated_at: p.updated_at, must_read: p.must_read, read_at: hasRead(h, p, staffId) ? h.read[p.id][staffId].at : null }))
export interface Todo { staff_id: string; key: string; body: string }
/** What to put in someone's notices: each page once a version, each request once. */
export function todosFor(h: Handbook, staffId: string, docs: Parameters<typeof isBrought>[1], now: number): Todo[] {
  const fresh = (iso: string) => now - Date.parse(iso) < 14 * 86_400_000
  return [
    ...h.pages.filter(p => p.on && p.must_read && fresh(p.updated_at) && !hasRead(h, p, staffId)).map(p => ({ staff_id: staffId, key: `todo|page|${p.id}|${p.v}`, body: `Please read “${p.title}” in the handbook.` })),
    ...h.asks.filter(a => a.staff_id === staffId && !a.cancelled && fresh(a.asked_at) && !isBrought(a, docs)).map(a => ({ staff_id: staffId, key: `todo|paper|${a.id}`, body: `Your manager asked for this: ${askLabel(a)}. Add it under Certificates.` })),
  ]
}
