export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { applyDuePrices } from '@/lib/pos/due-prices'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'

export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  // POS-1 — the 5-minute job has normally done these already, on the venue's date. This is the safety net
  // and the once-a-day note to the owner. It used UTC's date and ran at 3pm, half a trading day late.
  const due = await applyDuePrices(supabaseAdmin)
  const now = new Date().toISOString()
  const reverted = due.ended
  const { data: applied, error: appliedErr } = await supabaseAdmin
    .from('pos_scheduled_price_changes')
    .select('id, product_id, business_id')
    .eq('status', 'active').gte('applied_at', new Date(Date.now() - 24 * 3600_000).toISOString())
  if (appliedErr) console.error('[price-schedules]', appliedErr.message)
  const toActivate = applied ?? []
  const activated = toActivate.length

  if (activated > 0) {
    const bizIds = new Set((toActivate ?? []).map(r => String(r.business_id)))
    for (const bizId of bizIds) {
      const fired = (toActivate ?? []).filter(r => String(r.business_id) === bizId)
      const names = fired.map(r => `product ${String(r.product_id).slice(0, 8)}`).join(', ')
      try {
        await supabaseAdmin.from('aria_actions').insert({
          business_id: bizId,
          category: 'pricing',
          title: fired.length + ' scheduled price change' + (fired.length > 1 ? 's' : '') + ' applied today',
          recommendation: 'Price updates applied: ' + names + '. Review your current prices.',
          expected_impact: '0.00',
          confidence: 'high',
          status: 'completed',
          source: 'cron:price-schedules',
          priority: 'medium',
          payload: { activated: fired.length, date: new Date().toISOString().slice(0, 10) },
        })
      } catch (e) { console.error('[non-fatal]', e) }
    }
  }

  console.log(`[price-schedules] activated=${activated} reverted=${reverted}`)
  return NextResponse.json({ activated, reverted, timestamp: now })
}
