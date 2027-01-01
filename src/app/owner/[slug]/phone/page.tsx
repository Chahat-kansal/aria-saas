import { notFound, redirect } from 'next/navigation'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { resolveMembership } from '@/lib/access/membership'
import { resolveTeamActor } from '@/lib/staff/team-actor'
import { PhoneHome } from '@/components/owner-phone/PhoneHome'

export const dynamic = 'force-dynamic'

/**
 * ARIA-PHONE-1 — the phone's home screen. The layout above has already checked this person belongs to
 * the venue; this page needs to know WHICH they are, because a linked manager is shown neither takings
 * nor the owner's pages. Only the kind of business is read, never its billing or identity columns.
 */
export default async function OwnerPhonePage({ params }: { params: Promise<{ slug: string }> | { slug: string } }) {
  const { slug } = 'then' in params ? await params : params
  const { data: { user } } = await createServerSupabaseClient().auth.getUser()
  if (!user) redirect('/login')
  const id = await resolveBusinessId(supabaseAdmin, slug)
  if (!id) notFound()
  const membership = await resolveMembership(user.id, id)
  if (!membership) redirect('/dashboard')
  const { data, error } = await supabaseAdmin.from('businesses').select('industry').eq('id', id).maybeSingle()
  if (error) console.error('[owner-phone] industry read failed:', error.message)
  // What Aria finds and fixes goes to the shop this person is working in. With another shop's phone screen open she stays off it.
  const actor = membership.is_owner ? await resolveTeamActor() : null
  const ariaHere = !!actor && typeof actor === 'object' && actor.kind === 'owner' && actor.businessId === id
  return <PhoneHome ariaHere={ariaHere} isOwner={membership.is_owner} industry={String(data?.industry ?? '')} />
}
