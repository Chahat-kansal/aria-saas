export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { notFound } from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { businessToday } from '@/lib/date-au'
import { GiftOpen } from './GiftOpen'

// Whoever has the link can spend the card, so it is kept out of search engines and out of the addresses we pass on.
export const metadata = { title: 'A gift for you', robots: { index: false, follow: false }, referrer: 'no-referrer' as const }

export default async function GiftOpenPage({ params }: { params: { slug: string; id: string } }) {
  const slug = decodeURIComponent(params.slug ?? '').toLowerCase()
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(params.id)) notFound()
  const bid = slug ? await resolveBusinessId(supabaseAdmin, slug) : null
  if (!bid) notFound()
  const [{ data: card, error }, { data: biz }] = await Promise.all([
    supabaseAdmin.from('pos_gift_cards').select('code, balance, initial_balance, recipient_name, personal_message, expires_at, is_active').eq('id', params.id).eq('business_id', bid).maybeSingle(),
    supabaseAdmin.from('businesses').select('name, timezone').eq('id', bid).maybeSingle(),
  ])
  if (error) throw new Error(error.message)
  if (!card) notFound()
  const expires = card.expires_at ? String(card.expires_at).slice(0, 10) : null
  const state = !card.is_active ? 'off' : expires && expires < businessToday(biz?.timezone as string | null) ? 'expired' : Number(card.balance) > 0 ? 'ok' : 'spent'
  return <GiftOpen id={params.id} slug={slug} shop={(biz?.name as string) ?? 'the shop'} code={state === 'ok' ? String(card.code) : null} balance={Number(card.balance) || 0} amount={Number(card.initial_balance) || 0} to={(card.recipient_name as string | null) ?? ''} message={(card.personal_message as string | null) ?? ''} expires={expires} state={state} />
}
