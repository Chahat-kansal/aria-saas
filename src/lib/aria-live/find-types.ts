/** ARIA-LIVE-1 — something Aria found in the shop, and the way to fix it on the spot. Shared by the server that looks and the character that acts. Pure. */
export type FindIcon = 'milk' | 'clock' | 'bread' | 'bag' | 'star' | 'coins' | 'person' | 'mail' | 'note'
interface Send { url: string; method: 'POST' | 'PATCH'; body: Record<string, unknown> }
export type Fix =
  /** One tap, and it is saved. `tells` says who hears about it, when anybody does. */
  | { type: 'tap'; label: string; done: string; tells?: string } & Send
  /** One thing only the owner knows, then it is saved. The answer goes into body[field]. */
  | { type: 'ask'; label: string; done: string; ask: string; input: 'time' | 'money'; field: string; value: string; /** For a time: the day it belongs to, and the time it must come after. */ day?: string; after?: string } & Send
  /** Aria drafts it, the owner reads and changes it, then it is saved. */
  | { type: 'write'; label: string; done: string; draft: Send; field: string } & Send
  /** Opens the full scene: crates, people, the stamp. */
  | { type: 'scene'; label: string; job: 'stock' | 'shift' | 'price'; id?: string }
  | { type: 'open'; label: string; href: string }
  | { type: 'call'; label: string; tel: string }
export interface Find {
  id: string; icon: FindIcon
  /** 0 to 100. From 60 up she says so on any page; below that only where it belongs. */
  weight: number
  title: string; why: string
  /** Pages it belongs to (the start of the address), and the words to look for on them. */
  pages: string[]; spots: string[]
  fixes: Fix[]
}
export interface Finds { finds: Find[]; unread: string[] }
export interface Happened { at: string; events: Array<{ id: string; kind: 'sale' | 'order' | 'booking' | 'in' | 'out'; words: string; href: string }> }

/** What is sent for an answer the owner typed. null when it makes no sense, with the words to say. */
export function answerBody(f: Extract<Fix, { type: 'ask' }>, raw: string): { body: Record<string, unknown> } | { error: string } {
  if (f.input === 'money') { const n = Number(raw.replace(/[$,\s]/g, '')); return n > 0 && n < 100_000 ? { body: { ...f.body, [f.field]: Math.round(n * 100) / 100 } } : { error: 'I need an amount, like 2.40.' } }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(raw) || !f.day) return { error: 'I need a time.' }
  // Finished "before" it started means after midnight.
  const day = f.after && raw <= f.after ? new Date(Date.parse(f.day + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10) : f.day
  return { body: { ...f.body, [f.field]: `${day}T${raw}` } }
}
/** What she brings up now: what belongs to this page first, then anything heavy enough to interrupt for. Nothing that was put off today,
 *  and after three "not today" she only speaks up for what cannot wait. */
export function nextFind(finds: Find[], path: string, later: Set<string>, home: boolean): Find | null {
  const open = finds.filter(f => !later.has(f.id)), on = (f: Find) => f.pages.some(p => path === p || path.startsWith(p + '/'))
  const from = later.size >= 3 ? 85 : home ? 0 : 60
  return open.find(on) ?? open.find(f => f.weight >= from) ?? null
}
