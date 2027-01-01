import { supabaseAdmin } from '@/lib/supabase-admin'
import { differences, changedSince, inWords, UNDO_TABLES, type UndoPart, type UndoRow, type UndoTable } from './undo'

type Row = Record<string, unknown>
export interface Before { table: UndoTable; keys: Array<string | number> | null; /** Only these are kept: a sale that moves the stock in the same second is not part of this change. */ cols?: string[]; rows: Row[] }

/** `businesses` has no business_id: its own id is the venue. */
const owner = (t: UndoTable) => (t === 'businesses' ? 'id' : 'business_id')
/** Only these columns of the venue's own row, whatever else is on it. */
const COLUMNS: Partial<Record<UndoTable, string>> = { businesses: 'id,name,timezone' }

async function read(table: UndoTable, businessId: string, keys: Before['keys'], cols?: string[]): Promise<Row[]> {
  const t = UNDO_TABLES[table], wanted = cols ? [...new Set<string>([t.key, t.name, ...(t.stamp ? [t.stamp] : []), ...cols])].join(',') : COLUMNS[table] ?? '*'
  const out: Row[] = [], lots = keys ? Array.from({ length: Math.ceil(keys.length / 100) }, (_, i) => keys.slice(i * 100, i * 100 + 100)) : [null]
  for (const k of lots) {
    const q = supabaseAdmin.from(table).select(wanted).eq(owner(table), businessId)
    const { data, error } = await (k ? q.in(UNDO_TABLES[table].key, k) : q.limit(1000))
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as unknown as Row[]))
  }
  return out
}

/** Read the rows a change is about to touch. null = it could not be read: the change goes ahead and simply cannot be undone. */
export async function beforeChange(table: UndoTable, businessId: string, keys: Before['keys'] = null, cols?: string[]): Promise<Before | null> {
  try { return { table, keys, cols, rows: await read(table, businessId, keys, cols) } } catch (e) { console.error('[undo] not readable before the change:', e instanceof Error ? e.message : e); return null }
}
/** What the change really did, read back from the database. */
export async function afterChange(businessId: string, before: Array<Before | null>): Promise<UndoPart[] | null> {
  if (before.some(b => !b)) return null
  try {
    const parts: UndoPart[] = []
    for (const b of before as Before[]) { const p = differences(b.table, b.rows, await read(b.table, businessId, b.keys, b.cols)); if (p.rows.length) parts.push(p) }
    return parts.length ? parts : null
  } catch (e) { console.error('[undo] not readable after the change:', e instanceof Error ? e.message : e); return null }
}

/** Write the change down so it can be undone for an hour. The save has already happened: this never fails it. */
export async function keepUndo(i: { businessId: string; userId: string | null; what: string; before: Array<Before | null> }): Promise<{ undo_id?: string; undo_what?: string }> {
  const parts = await afterChange(i.businessId, i.before)
  if (!parts) return {}
  return writeDown({ ...i, entity: parts[0].table, ids: parts.flatMap(p => p.rows.map(r => r.key)), beforeState: { undo: parts }, changes: inWords(parts) })
}
export async function writeDown(i: { businessId: string; userId: string | null; what: string; entity: string; ids: string[]; beforeState: Row; changes: string[] }): Promise<{ undo_id?: string; undo_what?: string }> {
  try {
    const { data, error } = await supabaseAdmin.from('aria_action_log').insert({
      business_id: i.businessId, user_id: i.userId, action_type: i.what, entity_type: i.entity, entity_ids: i.ids, before_state: i.beforeState,
      after_state: { changes: i.changes, affected: i.ids.length, undoable: true }, triggered_by: 'owner_screen', executed_at: new Date().toISOString(),
    }).select('id').maybeSingle()
    if (error) { console.error('[undo] the change was not written down:', error.message); return {} }
    return data ? { undo_id: String((data as { id: unknown }).id), undo_what: i.changes.length === 1 ? i.changes[0] : `${i.changes[0]}, and ${i.ids.length - 1} more` } : {}
  } catch (e) { console.error('[undo] the change was not written down:', e instanceof Error ? e.message : e); return {} }
}

async function putBack(table: UndoTable, businessId: string, r: UndoRow): Promise<string | null> {
  const t = UNDO_TABLES[table]
  for (let attempt = 0; attempt < 3; attempt++) {
    const [now] = await read(table, businessId, [r.key]), no = changedSince(r, now ?? null)
    if (no) return no
    if (!r.now) {
      const { error } = await supabaseAdmin.from(table).insert({ ...r.was, [owner(table)]: businessId } as never)
      return error ? `${r.name} could not be put back: ${error.code === '23505' ? 'it is there again already' : 'the database refused it'}.` : null
    }
    // The write lands only on the row that was just compared. If it moved in between, compare again.
    let q = r.was
      ? supabaseAdmin.from(table).update({ ...r.was, ...(t.stamp ? { [t.stamp]: new Date().toISOString() } : {}) } as never).eq(t.key, r.key).eq(owner(table), businessId)
      : supabaseAdmin.from(table).delete().eq(t.key, r.key).eq(owner(table), businessId)
    if (t.stamp) q = now[t.stamp] === null || now[t.stamp] === undefined ? q.is(t.stamp, null) : q.eq(t.stamp, now[t.stamp] as string)
    const { data, error } = await q.select(t.key)
    if (error) return `${r.name} could not be put back: ${error.message}`
    if ((data ?? []).length) return null
  }
  return `${r.name} kept changing while it was being put back.`
}

/** All or nothing as far as the database allows: every row is checked before the first is written. */
export async function undoParts(businessId: string, parts: UndoPart[]): Promise<{ ok: boolean; count: number; error?: string }> {
  for (const p of parts) {
    const now = new Map((await read(p.table, businessId, p.rows.map(r => r.key))).map(r => [String(r[UNDO_TABLES[p.table].key]), r]))
    for (const r of p.rows) {
      const no = changedSince(r, now.get(r.key) ?? null)
      if (no) return { ok: false, count: 0, error: `Not undone: ${no} Nothing was changed.` }
    }
    const made = p.table === 'pos_promotions' ? p.rows.filter(r => !r.was).map(r => r.key) : []
    if (made.length) {
      const { data, error } = await supabaseAdmin.from('pos_promotion_redemptions').select('id').in('promotion_id', made).eq('business_id', businessId).limit(1)
      if (error) return { ok: false, count: 0, error: 'Not undone: could not check whether a customer has used it. Nothing was changed.' }
      if (data?.length) return { ok: false, count: 0, error: 'Not undone: a customer has already used this promotion. Switch it off instead.' }
    }
  }
  let count = 0
  for (const p of parts) for (const r of p.rows) {
    const no = await putBack(p.table, businessId, r)
    if (no) return { ok: false, count, error: count ? `Only part was undone: ${count} put back, then ${no}` : `Not undone: ${no}` }
    count++
  }
  return { ok: true, count }
}
