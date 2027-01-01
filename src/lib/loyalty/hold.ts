/**
 * MS-OFF-SWITCH — "hold points while I check a flag". pos_loyalty_config.fraud_auto_hold existed, said it held, and held nothing.
 *
 * When the owner has it on, a member with an open loyalty flag cannot spend points or stamps until the owner resolves it. They still earn.
 * A sale that is already made is never undone: the till hides the rewards beforehand (api/pos/loyalty/config sends the held ids), and if a
 * till had not heard yet, the points for that sale are still taken. Server only.
 */
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'

export const HELD_WORDS = 'These points are on hold while the owner checks a loyalty flag. They can release them under Loyalty.'
export async function holdOn(businessId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin.from('pos_loyalty_config').select('fraud_auto_hold').eq('business_id', businessId).limit(1).maybeSingle()
  if (error) throw new Error('loyalty settings read failed: ' + error.message)
  return data?.fraud_auto_hold === true
}
/** Everyone held at this shop. Empty when the switch is off. */
export async function heldMembers(businessId: string): Promise<string[]> {
  if (!(await holdOn(businessId))) return []
  const { data, error } = await allRows<{ customer_id: string | null }>(supabaseAdmin.from('loyalty_fraud_flags').select('customer_id').eq('business_id', businessId).eq('resolved', false).order('id'))
  if (error) throw new Error('loyalty flags read failed: ' + error.message)
  return [...new Set((data ?? []).map(f => f.customer_id).filter((x): x is string => !!x))]
}
export async function isHeld(businessId: string, customerId: string): Promise<boolean> {
  if (!(await holdOn(businessId))) return false
  const { data, error } = await supabaseAdmin.from('loyalty_fraud_flags').select('id').eq('business_id', businessId).eq('customer_id', customerId).eq('resolved', false).limit(1)
  if (error) throw new Error('loyalty flags read failed: ' + error.message)
  return (data ?? []).length > 0
}
/** Why this member cannot spend now, or null. Not being able to check is a reason: it is asked before anything is given. */
export async function whyHeld(businessId: string, customerId: string): Promise<{ status: number; error: string } | null> {
  try { return (await isHeld(businessId, customerId)) ? { status: 409, error: HELD_WORDS } : null }
  catch (e) { console.error('[loyalty-hold]', e instanceof Error ? e.message : e); return { status: 503, error: 'Loyalty could not be checked just now. Try again.' } }
}
