import { isStockTracked } from '@/lib/products/availability'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { pickProduct, belowPar, type WatchRequest } from './parse'

/**
 * OTHER-AI-45 P2 — save a chat watcher into aria_condition_alerts (the store the Intelligence → Condition
 * Alerts page already lists and toggles). WALL 6: the owner is only told "watching" when the row saved.
 */
export async function createWatcher(businessId: string, w: WatchRequest, said: string): Promise<{ ok: boolean; reply: string; label: string }> {
  const manage = ' Turn it off any time in Intelligence → Condition alerts.'
  if (w.kind === 'voids_above') {
    const label = `Voids over ${w.threshold} in ${w.period_hours === 1 ? 'an hour' : w.period_hours === 8 ? 'a shift (8h)' : 'a day (24h)'}`
    const { error } = await supabaseAdmin.from('aria_condition_alerts').insert({
      business_id: businessId, name: 'Watch: ' + label, condition_type: 'voids_above',
      condition_config: { type: 'voids_above', threshold: w.threshold, period_hours: w.period_hours, source: 'ask', said: said.slice(0, 300) },
      alert_channels: ['owner'], recipients: [], is_active: true, trigger_count: 0,
    })
    if (error) { console.error('[watchers] insert failed:', error.message); return { ok: false, label, reply: "I couldn't save that watcher just now — nothing is being watched yet. Try again in a minute." } }
    return { ok: true, label, reply: `Watching: I'll tell you when voids go over ${w.threshold} in ${label.split(' in ')[1]}. I check your POS every hour.` + manage }
  }

  const { data, error } = await supabaseAdmin.from('pos_products')
    .select('id, name, stock_quantity, reorder_point, low_stock_threshold, track_stock, track_inventory')
    .eq('business_id', businessId).eq('is_active', true)
    .ilike('name', '%' + w.term.replace(/[\\%_]/g, c => '\\' + c) + '%').limit(20)
  if (error) { console.error('[watchers] product read failed:', error.message); return { ok: false, label: w.term, reply: "I couldn't read your products just now — nothing is being watched yet. Try again in a minute." } }
  const rows = (data ?? []) as Array<{ id: string; name: string; stock_quantity: number | null; reorder_point: number | null; low_stock_threshold: number | null; track_stock: boolean | null; track_inventory?: boolean | null }>
  if (!rows.length) return { ok: false, label: w.term, reply: `I couldn't find a product called "${w.term}" — nothing is being watched. Check the name in Products and ask again.` }
  const { pick, ambiguous } = pickProduct(rows, w.term)
  if (!pick) return { ok: false, label: w.term, reply: `"${w.term}" matches ${rows.length > 5 ? 'several' : rows.length} products: ${ambiguous.map(a => a.name).join(', ')}. Which one? Say the full name and I'll watch it.` }
  const par = Number(pick.reorder_point) > 0 ? Number(pick.reorder_point) : Number(pick.low_stock_threshold) > 0 ? Number(pick.low_stock_threshold) : null
  if (w.threshold === 'par' && par == null) return { ok: false, label: pick.name, reply: `${pick.name} has no par (reorder level) set, so "below par" has nothing to compare with. Set its reorder level in Products, or give me a number ("below 6").` }
  const level = w.threshold === 'par' ? par! : w.threshold
  const label = `${pick.name} below ${w.threshold === 'par' ? 'par (' + level + ')' : level}`
  const { error: insErr } = await supabaseAdmin.from('aria_condition_alerts').insert({
    business_id: businessId, name: 'Watch: ' + label, condition_type: 'stock_below',
    condition_config: { type: 'stock_below', product_id: pick.id, product_name: pick.name, threshold: w.threshold === 'par' ? null : w.threshold, par: w.threshold === 'par', source: 'ask', said: said.slice(0, 300) },
    alert_channels: ['owner'], recipients: [], is_active: true, trigger_count: 0,
  })
  if (insErr) { console.error('[watchers] insert failed:', insErr.message); return { ok: false, label, reply: "I couldn't save that watcher just now — nothing is being watched yet. Try again in a minute." } }
  const now = pick.stock_quantity == null ? 'unknown' : String(Number(pick.stock_quantity))
  const already = w.threshold === 'par' ? belowPar(pick) : pick.stock_quantity == null ? null : Number(pick.stock_quantity) < level
  return {
    ok: true, label,
    reply: `Watching: I'll tell you when **${pick.name}** goes below ${w.threshold === 'par' ? 'par (' + level + ')' : level}. On hand now: ${now}.`
      + (already ? ' It is already below — you\'ll hear on the next hourly check.' : '') + (!isStockTracked(pick) ? ' Note: stock tracking is off for this product, so its count won\'t move with sales until you turn it on.' : '') + manage,
  }
}
