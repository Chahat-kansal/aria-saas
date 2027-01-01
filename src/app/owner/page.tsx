import { redirect } from 'next/navigation'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveMembership } from '@/lib/access/membership'
import { ownerAppPath } from '@/lib/owner-entry'

export const dynamic = 'force-dynamic'

/**
 * GAPS-1 (B4) — /owner → the owner app of the venue this person is working in. The target layout does
 * its own membership check again; this page only finds the slug, and only for a venue they belong to.
 */
export default async function OwnerEntry({ searchParams }: {
  searchParams?: Promise<{ to?: string; id?: string }> | { to?: string; id?: string }
}) {
  const sp = searchParams && 'then' in searchParams ? await searchParams : searchParams
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: active, error: activeErr } = await supabaseAdmin
    .from('user_active_business').select('business_id').eq('user_id', user.id).maybeSingle()
  if (activeErr) console.error('[owner] active venue read failed:', activeErr.message)

  let businessId = (active?.business_id as string | undefined) ?? null
  if (businessId && !(await resolveMembership(user.id, businessId))) businessId = null
  let slug: string | null = null
  if (businessId) {
    const { data, error } = await supabaseAdmin.from('businesses').select('slug').eq('id', businessId).maybeSingle()
    if (error) console.error('[owner] slug read failed:', error.message)
    slug = (data?.slug as string | undefined) ?? null
  }
  if (!slug) {
    const { data, error } = await supabaseAdmin.from('businesses').select('slug')
      .eq('user_id', user.id).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
    if (error) console.error('[owner] first venue read failed:', error.message)
    slug = (data?.slug as string | undefined) ?? null
  }
  redirect(slug ? ownerAppPath(slug, sp?.to, sp?.id) : '/dashboard')
}
