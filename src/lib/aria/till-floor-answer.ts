import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { formatPrice, isDietarySafetyQuestion, matchCatalogue } from '@/lib/aria/public-chat-guard'
import { isSoldOut, isStockTracked } from '@/lib/products/availability'

type Row = { id: string; name: string | null; price: number | null; stock_quantity: number | null; track_stock: boolean | null; track_inventory: boolean | null; status: string | null }
/**
 * MB13 — what anybody serving at the till may ask Aria without the "View reports" permission: the price and stock of an item they name, and what
 * is running low. Both are already on the till's own screen. Read from the shop's records by code; no takings are read and no model is called.
 * null = the question is about something else.
 */
export async function tillFloorAnswer(businessId: string, message: string): Promise<string | null> {
  if (isDietarySafetyQuestion(message)) return 'For allergies and diets, check the product’s own label and the allergen records. Aria never answers that from memory.'
  const { data, error } = await allRows<Row>(supabaseAdmin.from('pos_products').select('id, name, price, stock_quantity, track_stock, track_inventory, status').eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).order('id'))
  if (error) { console.error('[till-floor-answer] products not read:', error.message); return 'The products could not be read just now. Try again in a moment.' }
  const rows = data ?? []
  const left = (r: Row) => isSoldOut(r) ? 'marked sold out' : !isStockTracked(r) ? 'stock is not counted for this' : r.stock_quantity === null ? 'not counted yet' : `${Number(r.stock_quantity)} in stock`
  if (/\b(low stock|running (low|out)|low on|reorder)\b/i.test(message)) {
    const low = rows.filter(r => isStockTracked(r) && !isSoldOut(r) && r.stock_quantity !== null && Number(r.stock_quantity) < 10).sort((a, b) => Number(a.stock_quantity) - Number(b.stock_quantity))
    return low.length ? `Under 10 left: ${low.slice(0, 10).map(r => `${r.name} (${Number(r.stock_quantity)})`).join(', ')}${low.length > 10 ? `, and ${low.length - 10} more` : ''}.` : 'Nothing counted is under 10 right now.'
  }
  const hit = matchCatalogue(message, rows.map(r => ({ id: r.id, name: String(r.name ?? ''), kind: 'product' as const, priceCents: r.price === null ? null : Math.round(Number(r.price) * 100), stock: null })), 5)
  if (!hit.length || /\b(takings?|revenue|sales|sold|profit|margin|cost)\b/i.test(message)) return null
  return hit.map(i => `${i.name}: ${i.priceCents === null ? 'no price set' : formatPrice(i.priceCents).replace('A$', '$')}, ${left(rows.find(r => r.id === i.id)!)}.`).join('\n')
}
