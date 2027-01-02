import { showsMark } from '@/lib/brand/powered-by'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Seller } from '@/lib/pos/invoice'

/** The seller on a receipt: what the owner typed in receipt settings, else what the business profile says. */
export async function readSeller(db: SupabaseClient, businessId: string): Promise<Seller | null> {
  const [biz, set, mark] = await Promise.all([
    db.from('businesses').select('name, abn, gst_registered, address, formatted_address, phone, logo_url').eq('id', businessId).maybeSingle(),
    db.from('pos_settings').select('receipt_business_name, business_abn, receipt_abn, abn, business_address, business_phone').eq('business_id', businessId).maybeSingle(),
    showsMark(businessId),
  ])
  if (biz.error) { console.error('[seller]', biz.error.message); return null }
  if (set.error) console.error('[seller] receipt settings unread:', set.error.message)
  const b = biz.data as Record<string, string | boolean | null> | null, s = set.data as Record<string, string | null> | null
  if (!b) return null
  const pick = (...v: unknown[]) => (v.find(x => typeof x === 'string' && x.trim()) as string | undefined)?.trim() ?? null
  return {
    name: pick(s?.receipt_business_name, b.name) ?? '', abn: pick(s?.business_abn, s?.receipt_abn, s?.abn, b.abn), gst_registered: (b.gst_registered as boolean | null) ?? null,
    address: pick(s?.business_address, b.formatted_address, b.address), phone: pick(s?.business_phone, b.phone),
    logo: (b.logo_url as string | null) ?? null, ...(mark ? {} : { powered_by: false }),
  }
}
