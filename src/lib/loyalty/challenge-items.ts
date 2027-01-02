/**
 * A loyalty challenge never asks anybody to buy more of something 18+. Which items those are is the till's own rule (licence/alcohol.ts is18Plus): strength,
 * the 18+ tick, or a shelf that sells drink. An item that cannot be found, or a read that failed, counts as 18+ here: the customer is asked for nothing. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { is18Plus, type LicenceItem } from '@/lib/licence/alcohol'
import { LICENCE_COLUMNS } from '@/lib/licence/online'
import { allRowsFor } from '@/lib/pos/read-all'

type Product = LicenceItem & { id: string; name: string | null }
const COLS = 'id, name, ' + LICENCE_COLUMNS
const key = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()
const shelf = (p: Product) => [p.pos_categories].flat().map(c => key(c?.name)).filter(Boolean)
const orThrow = <T,>(r: { data: T | null; error: { message: string } | null }, what: string): T => { if (r.error || !r.data) throw new Error(what + ' read failed: ' + (r.error?.message ?? 'no answer')); return r.data }

/** The products behind some sale lines, removed ones too: what was sold stays what it was. */
const byId = async (bid: string, ids: Array<string | null>) => orThrow(await allRowsFor(ids, some => supabaseAdmin.from('pos_products').select(COLS).eq('business_id', bid).in('id', some).order('id')), 'pos_products') as unknown as Product[]

export interface Line { product_id: string | null; product_name: string | null }
/** Sale lines that may count towards something: known items that are not 18+, each with the shelves it is on. */
export async function open18<L extends Line>(bid: string, lines: L[]): Promise<Array<L & { shelves: string[] }>> {
  const found = new Map((await byId(bid, lines.map(l => l.product_id))).map(p => [p.id, p]))
  return lines.flatMap(l => { const p = l.product_id ? found.get(l.product_id) : undefined; return p && !is18Plus(p) ? [{ ...l, shelves: shelf(p) }] : [] })
}
export const isTarget = (l: Line & { shelves: string[] }, target: string) => key(l.product_name) === key(target) || l.shelves.includes(key(target))

/** The targets a customer may not be asked to buy: everything of that name (or on that shelf) is 18+, or nothing of it can be found. One with both kinds is allowed, and counts the others only. */
export async function blockedTargets(bid: string, targets: Array<string | null | undefined>): Promise<Set<string>> {
  const names = [...new Set(targets.filter((t): t is string => !!t?.trim()))]
  if (!names.length) return new Set()
  const shelves = orThrow(await allRowsFor(names, some => supabaseAdmin.from('pos_categories').select('id, name').eq('business_id', bid).in('name', some).order('id')), 'pos_categories') as unknown as Array<{ id: string }>
  const [named, shelved, sold] = await Promise.all([
    allRowsFor(names, some => supabaseAdmin.from('pos_products').select(COLS).eq('business_id', bid).in('name', some).order('id')),
    allRowsFor(shelves.map(s => s.id), some => supabaseAdmin.from('pos_products').select(COLS).eq('business_id', bid).in('category_id', some).order('id')),
    // An item renamed since is found through what was sold under its old name.
    Promise.all(names.map(n => supabaseAdmin.from('pos_sale_items').select('product_id, product_name').eq('business_id', bid).eq('product_name', n).not('product_id', 'is', null).order('created_at', { ascending: false }).limit(50))),
  ])
  const lines = sold.flatMap(r => orThrow(r, 'pos_sale_items') as unknown as Line[]), past = new Map((await byId(bid, lines.map(l => l.product_id))).map(p => [p.id, p]))
  const now = [...orThrow(named, 'pos_products'), ...orThrow(shelved, 'pos_products')] as unknown as Product[]
  return new Set(names.filter(n => {
    const k = key(n), all = [...now.filter(p => key(p.name) === k || shelf(p).includes(k)), ...lines.filter(l => key(l.product_name) === k).flatMap(l => past.get(l.product_id!) ?? [])]
    return !all.some(p => !is18Plus(p))
  }))
}
/** The challenges a customer may see. */
export async function mayBeShown<C extends { target_item?: string | null }>(bid: string, list: C[]): Promise<C[]> {
  try { const no = await blockedTargets(bid, list.map(c => c.target_item)); return list.filter(c => !c.target_item || !no.has(c.target_item)) }
  catch (e) { console.error('[challenges] items not checked, so item challenges are not shown:', (e as Error).message); return list.filter(c => !c.target_item) }
}
/** For the owner: running challenges kept from customers, by item. Null = could not be checked. */
export async function keptBack(bid: string, now = new Date()): Promise<Array<{ item: string; count: number }> | null> {
  const { data, error } = await supabaseAdmin.from('loyalty_challenges').select('target_item').eq('business_id', bid).eq('status', 'active').not('target_item', 'is', null).gt('expires_at', now.toISOString()).order('created_at', { ascending: false }).limit(1000)
  if (error) { console.error('[challenges] not read for the owner:', error.message); return null }
  try {
    const items = (data ?? []).map(r => String(r.target_item)), no = await blockedTargets(bid, items)
    return [...no].map(item => ({ item, count: items.filter(i => i === item).length }))
  } catch (e) { console.error('[challenges] items not checked for the owner:', (e as Error).message); return null }
}
