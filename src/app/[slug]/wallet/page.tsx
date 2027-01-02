export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRowsFor } from '@/lib/pos/read-all'
import { notFound } from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { APPLE_PASS_SIGNED, appleConfigured, googleConfigured } from '@/lib/loyalty/wallet-pass'
import { WalletClient } from './WalletClient'
import { nearbyShops } from '@/lib/cx/shop-extras'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { getCxSessionServer } from '@/lib/cx/get-cx-session'
import { resolveCxCustomer } from '@/lib/cx/resolve-cx-customer'
import { rewardProgress, type RedemptionRule, type RewardProgress } from '@/lib/loyalty/closest-reward'

export const metadata = { title: 'Loyalty card' }

export default async function WalletPage({ params }: { params: { slug: string } }) {
  const slug = decodeURIComponent(params.slug ?? '').toLowerCase()
  if (!slug) notFound()

  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) notFound()

  const { data: biz } = await supabaseAdmin
    .from('businesses')
    .select('id, name, slug, logo_url, community_cover_url')
    .eq('id', bid)
    .maybeSingle()
  if (!biz) notFound()

  const session = await getCxSessionServer(bid)

  let customerId: string | null = null
  let customerName: string | null = null
  let tier: string = 'Member'
  let walletBal: number = 0
  let pointsBalance: number = 0
  let programEnabled: boolean = true
  let preloadEnabled: boolean = false
  let pointValueCents: number = 1
  let identityId: string | null = null
  let progress: RewardProgress | null = null // STEAL-1 P5 — null = no card is drawn
  let earnTxns: Array<{ id: string; type: string; points_delta: number; reward_redeemed: string | null; item_name?: string | null; created_at: string }> = []
  let preloadTxns: Array<{ id: string; amount: number; type: string; description: string | null; created_at: string }> = []

  const nearby = await nearbyShops(bid)

  // Fetch loyalty config for the business (program state + point value)
  const { data: loyCfg } = await supabaseAdmin
    .from('pos_loyalty_config')
    .select('program_enabled, preload_enabled, point_value_cents, program_type, stamps_to_reward, stamp_reward_text')
    .eq('business_id', bid)
    .maybeSingle()
  if (loyCfg) {
    programEnabled  = (loyCfg as { program_enabled?: boolean | null }).program_enabled ?? true
    preloadEnabled  = !!(loyCfg as { preload_enabled?: boolean | null }).preload_enabled
    pointValueCents = Number((loyCfg as { point_value_cents?: number | null }).point_value_cents ?? 1)
  }

  if (session) {
    const customer = await resolveCxCustomer<{
      id: string; name: string | null; loyalty_tier: string | null; loyalty_identity_id: string | null; points_balance: number | null; stamps_count: number | null
    }>(session.identity_id, bid, 'id, name, loyalty_tier, loyalty_identity_id, points_balance, stamps_count')

    if (customer) {
      customerId    = customer.id
      customerName  = customer.name ?? null
      tier          = customer.loyalty_tier ?? 'Member'
      pointsBalance = Number(customer.points_balance ?? 0)

      if (loyCfg) {
        const { data: rules, error: rulesErr } = await supabaseAdmin.from('loyalty_reward_rules')
          .select('rule_type, threshold_value, config').eq('business_id', bid).eq('rule_type', 'redemption').eq('is_active', true)
        if (rulesErr) console.error('[wallet] rewards could not be read:', rulesErr.message)
        else progress = rewardProgress({
          programEnabled, programType: loyCfg.program_type as string | null, points: customer.points_balance, stamps: customer.stamps_count,
          stampsToReward: loyCfg.stamps_to_reward as number | null, stampRewardText: loyCfg.stamp_reward_text as string | null, rules: (rules ?? []) as RedemptionRule[],
        })
      }

      // Fetch short_code from loyalty_identity for barcode — falls back to UUID if not yet set
      const { data: identRow } = await supabaseAdmin
        .from('loyalty_identity')
        .select('short_code')
        .eq('id', session.identity_id)
        .maybeSingle()
      const shortCode = (identRow as { short_code?: string | null } | null)?.short_code ?? null
      identityId = shortCode ?? customer.loyalty_identity_id ?? null

      const [walletRes, earnRes, preloadRes] = await Promise.all([
        supabaseAdmin
          .from('loyalty_preload_accounts')
          .select('balance, currency')
          .eq('business_id', bid)
          .eq('customer_id', customerId)
          .maybeSingle(),
        supabaseAdmin
          .from('pos_loyalty_transactions')
          .select('id, type, points_delta, reward_redeemed, sale_id, created_at')
          .eq('business_id', bid)
          .eq('customer_id', customerId)
          .order('created_at', { ascending: false })
          .limit(10),
        supabaseAdmin
          .from('loyalty_preload_ledger')
          .select('id, amount, type:entry_type, description:note, created_at')
          .eq('business_id', bid)
          .eq('customer_id', customerId)
          .order('created_at', { ascending: false })
          .limit(10),
      ])

      walletBal   = Number((walletRes.data as { balance?: number | null } | null)?.balance ?? 0)
      preloadTxns = (preloadRes.data ?? []) as typeof preloadTxns

      // Enrich earn transactions with the top item from the linked sale
      const rawEarn = (earnRes.data ?? []) as Array<{ id: string; type: string; points_delta: number; reward_redeemed: string | null; sale_id?: string | null; created_at: string }>
      const saleIds = rawEarn.map(t => t.sale_id).filter((s): s is string => !!s)
      const saleItemMap: Record<string, string> = {}
      if (saleIds.length > 0) {
        const { data: items } = await allRowsFor(saleIds, some => supabaseAdmin
          .from('pos_sale_items')
          .select('sale_id, product_name')
          .in('sale_id', some)
          .order('line_total', { ascending: false }).order('id'))
        for (const item of (items ?? []) as Array<{ sale_id: string | null; product_name: string | null }>) {
          if (item.sale_id && item.product_name && !saleItemMap[item.sale_id]) {
            saleItemMap[item.sale_id] = item.product_name
          }
        }
      }
      earnTxns = rawEarn.map(t => ({
        ...t,
        item_name: t.sale_id ? (saleItemMap[t.sale_id] ?? null) : null,
      }))
    }
  }

  // EXTERNAL-1 — the button went to /loyalty/<id>#topup, and that page has no top-up. Credit is loaded by
  // staff at the till, so the card says that instead (WalletClient, preloadEnabled). Set a URL here when an
  // online top-up page exists.
  const topUpUrl: string | null = null

  return (
    <WalletClient
      slug={slug}
      bizName={(biz.name as string) ?? ''}
      heroImageUrl={(biz.community_cover_url as string | null) ?? null}
      isSignedIn={!!session}
      customerId={customerId}
      name={customerName}
      tier={tier}
      walletBal={walletBal}
      pointsBalance={pointsBalance}
      programEnabled={programEnabled}
      preloadEnabled={preloadEnabled}
      pointValueCents={pointValueCents}
      identityId={identityId}
      earnTxns={earnTxns}
      preloadTxns={preloadTxns}
      topUpUrl={topUpUrl}
      progress={progress}
      nearby={nearby}
      walletPass={{ apple: appleConfigured() && APPLE_PASS_SIGNED, google: googleConfigured() }}
    />
  )
}