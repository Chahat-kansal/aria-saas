import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveMembership } from './membership'

/**
 * Which shop's OWNER pages this person may use: the open shop when they own it or are a manager its owner linked, otherwise the oldest shop
 * they own, otherwise none. A cashier's sign-in can have a shop open too (user_active_business allows any till user), and seven marketing and
 * memory routes took that alone as proof (2 Jan 2027).
 */
export async function managerBid(userId: string): Promise<string | null> {
  const { data: active, error } = await supabaseAdmin.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (error) throw new Error('open shop not read: ' + error.message)
  const open = active?.business_id as string | undefined
  if (open && await resolveMembership(userId, open)) return open
  const { data: own, error: ownErr } = await supabaseAdmin.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  if (ownErr) throw new Error('own shop not read: ' + ownErr.message)
  return (own?.id as string | undefined) ?? null
}
