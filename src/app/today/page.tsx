import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { resolveOwnerBusinessId } from '@/lib/community/resolveOwnerBusinessId'
import TodayScreen from '@/components/aria-live/TodayScreen'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Today' }

/** ARIA-LIVE-1 — /today. The owner only: every read behind it checks again. */
export default async function TodayPage({ searchParams }: { searchParams?: Promise<{ practice?: string }> | { practice?: string } }) {
  const q = searchParams && 'then' in searchParams ? await searchParams : searchParams
  const supabase = createServerSupabaseClient(), { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  if (!(await resolveOwnerBusinessId(supabase, user.id))) redirect('/dashboard')
  return <TodayScreen practice={q?.practice === '1'} />
}
