/**
 * TEAM-3 — the shop handbook, who has read it, and papers the owner has asked for. Pure and client-safe; handbook-store.ts reads and
 * writes it (one agent_settings document, 'team_handbook', no new table).
 *
 * Reading is on the record as these words, by this person, on this date. When the words change everyone is asked again, unless the owner says it
 * is only a small fix; either way the old words and who read them are kept (TEAM-2). "Read" is not agreement to a contract: signing lives in New
 * starters. This is the ONE place for rules and policies, with one read record and one kind of notice.
 */
import { DOC_TYPES } from './doc-types'

export interface Page { id: string; title: string; body: string; /** Goes up when the words change and people must read it again. */ v: number; must_read: boolean; on: boolean; updated_at: string; /** Fingerprint of the title and words. The server works it out on every read (handbook-store.ts). */ hash?: string; /** Every earlier wording, oldest first. */ past?: Wording[] }
export interface Wording { v: number; title: string; body: string; hash: string; /** When these words went up. */ at: string }
/** `hash` = the exact words they read. Reads from before that was kept have none. `before` = what they read earlier. */
export interface Read { v: number; at: string; hash?: string; before?: Array<{ v: number; at: string; hash?: string }> }
export interface Ask { id: string; staff_id: string; type: string; name: string; asked_at: string; cancelled: boolean }
export interface Handbook { pages: Page[]; read: Record<string, Record<string, Read>>; asks: Ask[] }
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
/** Read, but the wording has had a small fix since. Said to the owner, so the record never claims they read words they did not. */
export const readEarlier = (h: Handbook, p: Page, staffId: string) => { const r = h.read[p.id]?.[staffId]; return hasRead(h, p, staffId) && !!r?.hash && !!p.hash && r.hash !== p.hash }
/** The page after an edit, its old words kept. `print` makes the fingerprint; `again` = the change matters, so everyone reads it again. */
export function editPage(was: Page, next: Pick<Page, 'title' | 'body' | 'must_read' | 'on'>, again: boolean, now: string, print: (title: string, body: string) => string): Page {
  const moved = was.body !== next.body || was.title !== next.title
  return {
    ...was, ...next, v: was.v + (moved && again ? 1 : 0), hash: print(next.title, next.body), updated_at: moved || (next.on && !was.on) || (next.must_read && !was.must_read) ? now : was.updated_at,
    past: moved ? [...(was.past ?? []), { v: was.v, title: was.title, body: was.body, hash: print(was.title, was.body), at: was.updated_at }] : was.past ?? [],
  }
}
/** Records a read, or says why not. Reading the same words twice keeps the first date. A phone still running last week's app sends no `hash`. */
export function markRead(h: Handbook, pageId: string, staffId: string, i: { v: number; hash?: string }, at: string): Handbook | string {
  const p = h.pages.find(x => x.id === pageId && x.on)
  if (!p) return 'That page is no longer in the handbook.'
  // The words moved while they were reading, so what they read is not what is there now.
  if (p.v !== i.v || (i.hash && p.hash && i.hash !== p.hash)) return 'This page has just changed. Read it again, then tick it.'
  const was = h.read[pageId]?.[staffId]
  if (was && was.v === p.v && (!was.hash || was.hash === p.hash)) return h
  const { before = [], ...last } = was ?? { v: 0, at: '' }
  return { ...h, read: { ...h.read, [pageId]: { ...h.read[pageId], [staffId]: { v: p.v, at, ...(p.hash ? { hash: p.hash } : {}), ...(was ? { before: [...before, last] } : {}) } } } }
}
/** A gap left in a page that was started from a template, like {{business}}. */
export const hasGap = (text: string) => /\{\{\s*[a-z_]+\s*\}\}/i.test(text)
/** What one person sees: pages that are on, and whether they still have to read each. */
export const pagesFor = (h: Handbook, staffId: string) => h.pages.filter(p => p.on).map(p => ({ id: p.id, title: p.title, body: p.body, v: p.v, updated_at: p.updated_at, must_read: p.must_read, hash: p.hash ?? null, read_at: hasRead(h, p, staffId) ? h.read[p.id][staffId].at : null, /** They read it before it changed. */ changed: !hasRead(h, p, staffId) && !!h.read[p.id]?.[staffId] }))
/** Pages they still have to read. */
export const toRead = (h: Handbook, staffId: string) => pagesFor(h, staffId).filter(p => p.must_read && !p.read_at)
export interface Todo { staff_id: string; key: string; body: string }
/** What to put in someone's notices: each page once a version, each request once. */
export function todosFor(h: Handbook, staffId: string, docs: Parameters<typeof isBrought>[1], now: number): Todo[] {
  const fresh = (iso: string) => now - Date.parse(iso) < 14 * 86_400_000
  return [
    ...h.pages.filter(p => p.on && p.must_read && fresh(p.updated_at) && !hasRead(h, p, staffId)).map(p => ({ staff_id: staffId, key: `todo|page|${p.id}|${p.v}`, body: p.v > 1 ? `“${p.title}” in the handbook has changed. Please read it again.` : `Please read “${p.title}” in the handbook.` })),
    ...h.asks.filter(a => a.staff_id === staffId && !a.cancelled && fresh(a.asked_at) && !isBrought(a, docs)).map(a => ({ staff_id: staffId, key: `todo|paper|${a.id}`, body: `Your manager asked for this: ${askLabel(a)}. Add it under Certificates.` })),
  ]
}
