/**
 * TEAM-2 — "is this the owner of the business they are working in?" for the few team routes only an owner may use
 * (sending a notice as urgent, clock-check settings, confirming a bank change). A manager login is not the owner; when
 * the owner can grant a manager permission, that check belongs beside this one. Server only.
 */
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getBid } from '@/lib/auth/get-bid'

export type OwnerCheck = { ok: true; user_id: string; business_id: string } | { ok: false; status: 401 | 403 | 400; error: string }

export async function requireOwner(): Promise<OwnerCheck> {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, status: 401, error: 'Unauthorized' }
  const bid = await getBid(supabase, user.id)
  if (!bid) return { ok: false, status: 400, error: 'No business' }
  const { data, error } = await supabaseAdmin.from('businesses').select('user_id').eq('id', bid).maybeSingle()
  if (error) throw new Error('businesses read failed: ' + error.message)
  if ((data as { user_id?: string } | null)?.user_id !== user.id) return { ok: false, status: 403, error: 'Only the owner of the business can do this.' }
  return { ok: true, user_id: user.id, business_id: bid }
}
