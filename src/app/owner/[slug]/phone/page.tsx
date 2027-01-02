import type { Viewport } from 'next'
import { notFound, redirect } from 'next/navigation'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { resolveMembership } from '@/lib/access/membership'
import { buildId } from '@/lib/owner-phone/about'
import { PhoneHome } from '@/components/owner-phone/PhoneHome'

export const dynamic = 'force-dynamic'
/** The phone's own bar takes the top colour of the wallpaper. */
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#ece6f0' }, { media: '(prefers-color-scheme: dark)', color: '#1b1a33' }] }

/**
 * ARIA-PHONE-1 — the phone's home screen. The layout above has already checked this person belongs to
 * the venue; this page needs to know WHICH they are, because a linked manager is shown neither takings
 * nor the owner's pages. Only the kind of business, where it is (for the weather) and the owner's own name are read, never its billing columns.
 * The name goes to the owner alone.
 */
export default async function OwnerPhonePage({ params }: { params: Promise<{ slug: string }> | { slug: string } }) {
  const { slug } = 'then' in params ? await params : params
  const { data: { user } } = await createServerSupabaseClient().auth.getUser()
  if (!user) redirect('/login')
  const id = await resolveBusinessId(supabaseAdmin, slug)
  if (!id) notFound()
  const membership = await resolveMembership(user.id, id)
  if (!membership) redirect('/dashboard')
  const { data, error } = await supabaseAdmin.from('businesses').select('industry, lat, lng, suburb, city, timezone, owner_name').eq('id', id).maybeSingle()
  if (error) console.error('[owner-phone] industry read failed:', error.message)
  return <PhoneHome build={buildId()} isOwner={membership.is_owner} industry={String(data?.industry ?? '')}
    name={membership.is_owner ? String(data?.owner_name ?? '').trim().split(/\s+/)[0] : ''}
    place={typeof data?.lat === 'number' && typeof data?.lng === 'number' ? { lat: data.lat, lng: data.lng, label: String(data.suburb ?? data.city ?? ''), tz: String(data.timezone ?? '') } : null} />
}
