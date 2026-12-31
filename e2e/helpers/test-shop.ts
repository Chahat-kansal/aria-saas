import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveTestBusinessId, assertSafeTestBusiness } from './test-business'

const TRIAL_DAYS = 14

/**
 * CI-REDIS-1 — puts the test account in front of an OPEN shop before a suite signs in. Both suites call it.
 *
 * Trial: both fixtures' 14-day trials ended by 8 Aug 2026. Since then /pos/terminal sent every test to
 * the upgrade page, and nothing said so: the till test only ever reported "product grid not found".
 * It is a normal trial, not is_internal, so the trial gate itself is still running in the tests.
 *
 * Active shop: the screens open whatever user_active_business says, while the database checks read
 * TEST_BUSINESS_ID. Setting one from the other is what makes them the same shop.
 *
 * Stock: every run sells something and nothing restocked it, so both products sat at 0 and could not be tapped.
 *
 * Writes only to a seeded fixture that the test account owns; anything else throws.
 */
export async function prepareTestShop(db: SupabaseClient, email: string): Promise<string> {
  const { data: page, error: usersErr } = await db.auth.admin.listUsers({ perPage: 1000 })
  if (usersErr) throw new Error('[test-shop] could not list users: ' + usersErr.message)
  const user = page.users.find(u => u.email?.toLowerCase() === email.toLowerCase())
  if (!user) throw new Error('[test-shop] TEST_USER_EMAIL has no account in this project')

  const id = assertSafeTestBusiness(await resolveTestBusinessId(user.id), 'prepare the test shop')
  const { data: shop, error } = await db.from('businesses').update({
    onboarding_complete: true,
    subscription_status: 'trial',
    trial_ends_at: new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString(),
  }).eq('id', id).eq('user_id', user.id).select('id').maybeSingle()
  if (error || !shop) throw new Error('[test-shop] could not open the test shop: ' + (error?.message ?? 'the test account does not own ' + id))

  const { error: activeErr } = await db.from('user_active_business')
    .upsert({ user_id: user.id, business_id: id }, { onConflict: 'user_id' })
  if (activeErr) throw new Error('[test-shop] could not make it the active shop: ' + activeErr.message)

  const { error: stockErr } = await db.from('pos_products')
    .update({ stock_quantity: 100 }).eq('business_id', id).eq('is_active', true)
  if (stockErr) throw new Error('[test-shop] could not restock the test shop: ' + stockErr.message)
  // What the till reads is the outlet's own count; the column above is only its fallback.
  const [{ data: products, error: pErr }, { data: outlets, error: oErr }] = await Promise.all([
    db.from('pos_products').select('id').eq('business_id', id).eq('is_active', true),
    db.from('pos_outlets').select('id').eq('business_id', id),
  ])
  if (pErr || oErr) throw new Error('[test-shop] could not read products or outlets: ' + (pErr ?? oErr)!.message)
  const counts = (outlets ?? []).flatMap(o => (products ?? []).map(p => ({ business_id: id, outlet_id: o.id, product_id: p.id, items_on_hand: 100 })))
  if (counts.length > 0) {
    const { error: countErr } = await db.from('pos_outlet_inventory').upsert(counts, { onConflict: 'business_id,product_id,outlet_id' })
    if (countErr) throw new Error('[test-shop] could not restock the outlet: ' + countErr.message)
  }
  return id
}
