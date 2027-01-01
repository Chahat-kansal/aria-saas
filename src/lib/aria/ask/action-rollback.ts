import { noted } from '@/lib/db/saved'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { adjustOutletStock, resolveOutletId } from '@/lib/inventory/outlet-stock'
import { readParts, UNDO_MS } from '@/lib/undo/undo'
import { undoParts } from '@/lib/undo/store'
import type { RosterUndo } from '@/lib/staff/roster-undo'

type Done = { ok: boolean; error?: string; reverted_count: number }
interface Move { product_id: string; outlet_id?: string | null; name?: string; from: number; to: number }

/** The count lives per shop (pos_outlet_inventory); undo used to write only the old copy on the product, so the real stock never went back. */
async function undoStock(businessId: string, moves: Move[]): Promise<{ ok: boolean; count: number; error?: string }> {
  const home = moves.every(m => m.outlet_id) ? null : await resolveOutletId(supabaseAdmin, businessId, null)
  const onHand = async (m: Move) => { const { data, error } = await supabaseAdmin.from('pos_outlet_inventory').select('items_on_hand').eq('business_id', businessId).eq('product_id', m.product_id).eq('outlet_id', String(m.outlet_id ?? home)).maybeSingle(); if (error) throw new Error(error.message); return data ? Number(data.items_on_hand) : null }
  for (const m of moves) if ((await onHand(m)) !== Number(m.to)) return { ok: false, count: 0, error: `Not undone: the stock of ${m.name ?? 'an item'} has moved since (a sale, a delivery or a count). Nothing was changed.` }
  let count = 0
  for (const m of moves) {
    const delta = Number(m.from) - Number(m.to), outletId = m.outlet_id ?? home
    if (delta) {
      const left = await adjustOutletStock(supabaseAdmin, { businessId, outletId, productId: m.product_id, delta })
      if (left === null) return { ok: false, count, error: `${count ? `Only part was undone: ${count} put back, then ` : 'Not undone: '}the stock of ${m.name ?? 'an item'} could not be changed.` }
      noted(await supabaseAdmin.from('pos_stock_adjustments').insert({ business_id: businessId, product_id: m.product_id, outlet_id: outletId, adjustment_qty: delta, reason: 'undo', adjusted_by: 'Undo' }), 'pos_stock_adjustments insert')
      noted(await supabaseAdmin.from('pos_products').update({ stock_quantity: left, updated_at: new Date().toISOString() }).eq('id', m.product_id).eq('business_id', businessId), 'pos_products update')
    }
    count++
  }
  return { ok: true, count }
}

/** `only` = the one kind of change this caller may undo (a manager who may edit rosters, and nothing else). */
export async function rollbackAction(logId: string, businessId: string, userId: string, by: { name: string; only?: string } = { name: 'Owner' }): Promise<Done> {
  const no = (error: string): Done => ({ ok: false, error, reverted_count: 0 })
  const { data: log, error: readError } = await supabaseAdmin.from('aria_action_log')
    .select('*').eq('id', logId).eq('business_id', businessId).maybeSingle()
  if (readError) return no('Could not read what was changed. Try again.')
  if (!log || (by.only && log.action_type !== by.only)) return no('That change was not found.')
  if (log.rolled_back_at) return no('This has already been undone.')
  if (Date.parse(String(log.executed_at)) < Date.now() - UNDO_MS) return no('It is more than an hour ago, so it can no longer be undone here.')

  const before = (log.before_state ?? {}) as Record<string, unknown>, parts = readParts(before), roster = before.roster as RosterUndo | undefined
  const moves = log.action_type === 'adjust_stock' ? (log.after_state as { moves?: Move[] } | null)?.moves : undefined
  if (!parts && !(roster && log.action_type === 'roster_saved') && !moves?.length) return no('This kind of change cannot be undone.')

  // Taken first, so two taps are one undo. Given back if nothing was put back.
  const at = new Date().toISOString()
  const { data: mine, error: claimError } = await supabaseAdmin.from('aria_action_log').update({ rolled_back_at: at, rollback_by: userId }).eq('id', logId).eq('business_id', businessId).is('rolled_back_at', null).select('id')
  if (claimError) return no('The undo could not be started. Nothing was changed.')
  if (!mine?.length) return no('This has already been undone.')
  let r: { ok: boolean; count: number; error?: string }
  try {
    r = parts ? await undoParts(businessId, parts) : roster ? await (await import('@/lib/staff/roster-undo')).undoRoster(supabaseAdmin, businessId, roster, { user_id: userId, name: by.name }) : await undoStock(businessId, moves!)
  } catch (e) { console.error('[undo] failed:', e instanceof Error ? e.message : e); r = { ok: false, count: 0, error: 'The undo did not finish. Check the item before trying again.' } }
  if (r.ok) return { ok: true, reverted_count: r.count }
  noted(await supabaseAdmin.from('aria_action_log').update({ ...(r.count ? {} : { rolled_back_at: null, rollback_by: null }), after_state: { ...(log.after_state as object), undo_failed: r.error ?? null } as never }).eq('id', logId).eq('business_id', businessId), 'aria_action_log update')
  return { ok: false, error: r.error, reverted_count: r.count }
}
