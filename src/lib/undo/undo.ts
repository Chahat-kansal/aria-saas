/**
 * M90 — ONE-HOUR UNDO. What a change altered is written beside it in aria_action_log, and undo puts exactly that back.
 *
 * Kept: only the columns that really changed, read from the database before and after, never what the request said. So undoing a price leaves a
 * name changed since alone, and a column that HAS moved since (someone else, a sale, an import) refuses the whole undo, before anything is written.
 * Nothing that was sent or paid is ever recorded here: a published roster, a message and a payment say so before they happen.
 */
type Row = Record<string, unknown>
export interface UndoRow { key: string; name: string; /** null = it did not exist before. */ was: Row | null; /** null = it was taken away. */ now: Row | null }
export interface UndoPart { table: UndoTable; rows: UndoRow[] }

/** The only tables undo may write, what names a row, and the columns that move by themselves (never recorded, never compared). */
export const UNDO_TABLES = {
  pos_products: { key: 'id', name: 'name', stamp: 'updated_at', skip: ['updated_at', 'last_scored_at'] },
  pos_promotions: { key: 'id', name: 'name', stamp: 'updated_at', skip: ['updated_at', 'current_uses'] },
  menu_configs: { key: 'id', name: 'menu_label', stamp: 'updated_at', skip: ['updated_at'] },
  business_hours: { key: 'day_of_week', name: 'day_of_week', stamp: null, skip: ['id', 'created_at'] },
  businesses: { key: 'id', name: 'name', stamp: null, skip: [] as string[] },
} as const
export type UndoTable = keyof typeof UNDO_TABLES
export const UNDO_MS = 3600_000

/** jsonb gives an object back with its keys in another order, so they are sorted before two values are compared. */
const flat = (v: unknown): string => JSON.stringify(v ?? null, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Row).sort(([a], [b]) => a.localeCompare(b))) : x))
export const same = (a: unknown, b: unknown) => flat(a) === flat(b)

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const called = (t: UndoTable, r: Row) => (t === 'business_hours' ? DAY[Number(r.day_of_week)] ?? 'A day' : String(r[UNDO_TABLES[t].name] ?? '') || 'Unnamed')

/** What differs between two readings of the same rows. */
export function differences(table: UndoTable, before: Row[], after: Row[]): UndoPart {
  const { key, skip } = UNDO_TABLES[table], no = new Set<string>(skip), id = (r: Row) => String(r[key])
  const was = new Map(before.map(r => [id(r), r])), now = new Map(after.map(r => [id(r), r])), rows: UndoRow[] = []
  const whole = (r: Row) => Object.fromEntries(Object.entries(r).filter(([k]) => !no.has(k) || k === 'current_uses'))
  for (const k of new Set([...was.keys(), ...now.keys()])) {
    const b = was.get(k), a = now.get(k)
    if (!b && a) { rows.push({ key: k, name: called(table, a), was: null, now: whole(a) }); continue }
    if (b && !a) { rows.push({ key: k, name: called(table, b), was: whole(b), now: null }); continue }
    const cols = Object.keys(a!).filter(c => c !== key && !no.has(c) && !same(b![c], a![c]))
    if (cols.length) rows.push({ key: k, name: called(table, a!), was: Object.fromEntries(cols.map(c => [c, b![c] ?? null])), now: Object.fromEntries(cols.map(c => [c, a![c] ?? null])) })
  }
  return { table, rows }
}

/** Why this row cannot be put back, or null. `now` is the row as it stands at this moment. */
export function changedSince(r: UndoRow, now: Row | null): string | null {
  if (!r.now) return now ? `${r.name} is there again already.` : null
  if (!now) return `${r.name} has been taken away since.`
  return Object.keys(r.now).some(c => c !== 'current_uses' && !same(r.now![c], now[c])) ? `${r.name} was changed again after this.` : null
}

const WORDS: Record<string, string> = { is_active: 'on sale', active: 'on', show_online: 'shown online', age_restricted: '18 or over', is_closed: 'closed', price: 'price', status: 'status', deleted_at: 'deleted', open_time: 'opens', close_time: 'closes', is_published: 'shown to customers', days_of_week: 'days', active_from: 'from', active_to: 'until', is_default: 'the main menu' }
const say = (c: string, v: unknown): string => (v === null || v === undefined || v === '' ? 'nothing' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : c === 'price' || /_(amount|price)$/.test(c) ? 'A$' + (Number(v) || 0).toFixed(2) : c === 'deleted_at' ? 'yes' : /_time$/.test(c) ? String(v).slice(0, 5) : c === 'status' ? String(v).replace('_', ' ') : typeof v === 'object' ? 'changed' : String(v).slice(0, 40))
const hoursSaid = (v: Row, else_: string) => (v.is_closed === true ? 'closed' : v.open_time && v.close_time ? `${say('open_time', v.open_time)} to ${say('close_time', v.close_time)}` : v.open_time ? `opens ${say('open_time', v.open_time)}` : v.close_time ? `closes ${say('close_time', v.close_time)}` : v.is_closed === false ? 'open' : else_)
const QUIET = /(_id|_ids|_config|brand_kit|section_order|item_overrides|_source)$/
/** The change in words for the list of what was done. Every value is one that was read. */
export function inWords(parts: UndoPart[], most = 12): string[] {
  const out = parts.flatMap(p => p.rows.map(r => {
    if (!r.was) return `Added ${r.name}`
    if (!r.now) return `Deleted ${r.name}`
    if (r.now.deleted_at && !r.was.deleted_at) return `Deleted ${r.name}`
    if (p.table === 'business_hours') return `${r.name}: ${hoursSaid(r.was, 'no hours')} → ${hoursSaid(r.now, 'no hours')}`
    const cols = Object.keys(r.now), loud = cols.filter(c => !QUIET.test(c)).slice(0, 4)
    return `${r.name}: ` + (loud.length ? loud.map(c => `${WORDS[c] ?? c.replace(/_/g, ' ')} ${say(c, r.was![c])} → ${say(c, r.now![c])}`).join(', ') : 'changed')
  }))
  return out.length > most ? [...out.slice(0, most), `and ${out.length - most} more`] : out
}

export const readParts = (before: unknown): UndoPart[] | null => {
  const u = (before as { undo?: unknown } | null)?.undo
  return Array.isArray(u) && u.length && u.every(p => p && typeof p === 'object' && String((p as UndoPart).table) in UNDO_TABLES && Array.isArray((p as UndoPart).rows)) ? (u as UndoPart[]) : null
}
