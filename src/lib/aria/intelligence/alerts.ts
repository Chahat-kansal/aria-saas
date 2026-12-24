import { allRows } from '@/lib/pos/read-all'
import { sendSMS } from '@/lib/clicksend'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { upsertAriaAction } from '@/lib/aria/upsert-aria-action'
import { belowPar } from '@/lib/aria/watchers/parse'

export async function checkComplianceExpiry(businessId: string): Promise<number> {
  const now = new Date()
  let created = 0
  for (const days of [90, 60, 30]) {
    const target = new Date(now)
    target.setDate(target.getDate() + days)
    const dateStr = target.toISOString().slice(0, 10)
    const { data: expiring } = await supabaseAdmin
      .from('compliance_items')
      .select('id, title')
      .eq('business_id', businessId)
      .eq('reminder_enabled', true)
      .eq('expiry_date', dateStr)
      .neq('status', 'done')
    for (const item of expiring ?? []) {
      await upsertAriaAction({
        business_id: businessId,
        category: 'compliance',
        title: `Compliance expiry: ${item.title}`,
        recommendation: `"${item.title}" expires in ${days} days. Renew now to stay compliant.`,
        expected_impact: '0.00',
        confidence: 'high',
        status: 'pending',
        source: 'aria_intelligence:compliance_expiry',
        priority: days <= 30 ? 'high' : 'medium',
        payload: { compliance_item_id: item.id, days_until_expiry: days },
      })
      created++
    }
  }
  return created
}

export interface AlertConditionConfig {
  type?: 'stock_below' | 'revenue_below' | 'no_sales' | 'negative_review_unanswered' | 'voids_above'
  product_id?: string
  product_name?: string
  category?: string
  threshold?: number
  period_hours?: number
  /** OTHER-AI-45 P2 — "below par": compare with the product's reorder_point (else low_stock_threshold). */
  par?: boolean
  /** OTHER-AI-45 P2 — 'ask' = the owner made this watcher in chat; a firing is delivered to them. */
  source?: string
}

export async function checkConditionAlerts(businessId: string): Promise<number> {
  let fired = 0

  // Use supabaseAdmin so cron context bypasses RLS and gets real rows
  const { data: alerts, error: alertsErr } = await supabaseAdmin.from('aria_condition_alerts')
    .select('*').eq('business_id', businessId).eq('is_active', true)
  // RULE 7 — an unreadable alert list is an error, never "no alerts". Every caller catches and reports it.
  if (alertsErr) throw new Error('aria_condition_alerts read failed: ' + alertsErr.message)

  for (const alert of alerts ?? []) {
    const config = alert.condition_config as AlertConditionConfig
    // condition_type column is authoritative; condition_config.type is a fallback for legacy rows
    const conditionType = String(alert.condition_type || config.type || '')
    let shouldFire = false
    let message = ''

    switch (conditionType) {
      case 'stock_below': {
        let q = supabaseAdmin.from('pos_products')
          .select('name,stock_quantity,reorder_point,low_stock_threshold').eq('business_id', businessId).eq('is_active', true)
          .not('track_stock', 'is', false).not('track_inventory', 'is', false)
        if (config.product_id) q = q.eq('id', config.product_id)
        else if (config.product_name) q = q.ilike('name', `%${config.product_name}%`)
        else if (config.category) q = q.eq('category', config.category)
        const { data: prods } = await q.limit(20)
        // OTHER-AI-45 P2 — a "below par" watcher compares with each product's own par; no par set → not
        // fired (unknown is not "low"). Every other stock alert keeps its threshold rule exactly as before.
        const low = (prods ?? []).filter((p: Record<string, unknown>) =>
          config.par
            ? belowPar(p as { stock_quantity: number | null; reorder_point: number | null; low_stock_threshold: number | null }) === true
            : (Number(p.stock_quantity) || 0) < (Number(config.threshold) || 10)
        )
        if (low.length > 0) {
          shouldFire = true
          message = `Stock alert: ${(low as Array<Record<string, unknown>>).map(p => `${String(p.name)} (${Number(p.stock_quantity) || 0} left)`).join(', ')}`
        }
        break
      }
      case 'revenue_below': {
        const hours = Number(config.period_hours) || 24
        const since = new Date(Date.now() - hours * 3600_000).toISOString()
        const { data: sales } = await allRows(supabaseAdmin.from('pos_sales')
          // RULE 6 — real sales only (was unfiltered: held drafts and refunds counted as takings).
          .select('total_amount').eq('business_id', businessId).eq('status', 'completed').gte('created_at', since).order('id'))
        const revenue = (sales ?? []).reduce((s, x: Record<string, unknown>) => s + (Number(x.total_amount) || 0), 0)
        // ASK-DECLUTTER-1 / GROUNDING-TEETH — a target made only of 9s (999999, the fabricated June target)
        // is a placeholder, not the owner's number: it never fires, so the owner never reads "$0 of $999,999".
        if (/^9{5,}(\.0+)?$/.test(String(config.threshold ?? '').trim())) break
        if (revenue < (Number(config.threshold) || 0)) {
          shouldFire = true
          message = `Revenue alert: only $${revenue.toFixed(2)} in last ${hours}h (target: $${(Number(config.threshold) || 0).toFixed(2)})`
        }
        break
      }
      case 'no_sales': {
        const hours = Number(config.period_hours) || 4
        const since = new Date(Date.now() - hours * 3600_000).toISOString()
        const { count } = await supabaseAdmin.from('pos_sales')
          .select('id', { count: 'exact', head: true })
          .eq('business_id', businessId).gte('created_at', since)
        if ((count ?? 0) === 0) {
          shouldFire = true
          message = `No sales in the last ${hours} hours — is the POS running?`
        }
        break
      }
      // OTHER-AI-45 P2 — "tell me if voids go over 5 today" (Toast's "flag odd voids", from the owner's words).
      case 'voids_above': {
        const hours = Number(config.period_hours) || 24
        const since = new Date(Date.now() - hours * 3600_000).toISOString()
        const { count, error: vErr } = await supabaseAdmin.from('pos_sales')
          .select('id', { count: 'exact', head: true })
          .eq('business_id', businessId).eq('status', 'voided').gte('created_at', since)
        if (vErr) throw new Error('pos_sales void count failed: ' + vErr.message)
        if ((count ?? 0) > (Number(config.threshold) || 0)) {
          shouldFire = true
          message = `${count} voids in the last ${hours === 1 ? 'hour' : hours + ' hours'} (your line: ${Number(config.threshold) || 0})`
        }
        break
      }
      case 'negative_review_unanswered': {
        const hours = Number(config.period_hours) || 48
        const since = new Date(Date.now() - hours * 3600_000).toISOString()
        const { data: reviews } = await supabaseAdmin.from('business_reviews')
          .select('id,rating,reviewer_name')
          .eq('business_id', businessId)
          .lte('rating', 2)
          .is('response_text', null)
          .gte('review_date', since)
          .limit(10)
        if ((reviews ?? []).length > 0) {
          shouldFire = true
          message = `${(reviews ?? []).length} negative review(s) unanswered for over ${hours}h`
        }
        break
      }
    }

    if (!shouldFire) continue

    // Debounce: don't re-fire within 4 hours
    const lastFired = alert.last_triggered_at ? new Date(String(alert.last_triggered_at)).getTime() : 0
    if (Date.now() - lastFired < 4 * 3600_000) continue

    await upsertAriaAction({
      business_id: businessId,
      category: 'sales',
      title: String(alert.name),
      recommendation: message,
      expected_impact: '0.00',
      confidence: 'high',
      status: 'pending',
      source: 'aria_intelligence:alert',
      priority: 'high',
      payload: { alert_id: alert.id, condition_type: conditionType, message },
    })

    await supabaseAdmin.from('aria_condition_alerts').update({
      last_triggered_at: new Date().toISOString(),
      trigger_count: (Number(alert.trigger_count) || 0) + 1,
    }).eq('id', String(alert.id))

    // Send SMS via owner phone if configured
    try {
      const { data: biz } = await supabaseAdmin.from('businesses')
        .select('phone,owner_phone,alert_sms_enabled,name').eq('id', businessId).maybeSingle()
      const phone = biz?.owner_phone ?? biz?.phone
      if (phone && biz?.alert_sms_enabled) {
        const body = `Aria alert for ${biz.name}: ${message}`
        await sendSMS(phone as string, body)
      }
    } catch { /* SMS failure is non-fatal */ }

    // OTHER-AI-45 P2 — a watcher the owner made in chat ("tell me when…") is delivered to THEM on the channels
    // they chose (push by default; SMS/email/WhatsApp only if opted in and verified). At most once per watcher
    // per venue day — the owner_notifications ledger refuses a second claim of the same key.
    if (config.source === 'ask') {
      const { deliverToOwner } = await import('@/lib/aria/proactive/channels')
      const { runKey } = await import('@/lib/aria/proactive/run-key')
      await deliverToOwner({
        businessId, kind: 'job', subjectKey: runKey('watch', String(alert.id), new Date().toISOString().slice(0, 10)),
        subjectType: 'job', reason: 'job_done', title: String(alert.name).replace(/^Watch: /, 'Aria: '), body: message,
        short: 'Aria: ' + message.slice(0, 280), url: '/dashboard/ask-aria/intelligence',
      })
    }

    fired++
  }
  return fired
}
