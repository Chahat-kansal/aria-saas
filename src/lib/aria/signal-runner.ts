import { supabaseAdmin } from '@/lib/supabase-admin'
import { computeAllSignalsForBusiness } from './signal-engine'
import { persistSignals } from './signal-store'
import { synthesizeFromSignals } from './anomaly-synth'
import { checkConditionAlerts } from './intelligence/alerts'

export async function runSignalsForBusiness(businessId: string): Promise<{ signal_count: number; alert_count: number }> {
  const signals = await computeAllSignalsForBusiness(businessId)
  await persistSignals(businessId, signals)

  const alerts = signals.filter(s => s.severity === 'alert' || s.severity === 'critical')
  if (alerts.length) {
    // Dedup: skip synthesis if same signal_types already fired in last 6 hours
    const sixHoursAgo = new Date(Date.now() - 6 * 3600 * 1000).toISOString()
    const { data: recentActions } = await supabaseAdmin
      .from('aria_actions')
      .select('payload')
      .eq('business_id', businessId)
      .eq('source', 'signal_engine')
      .gte('created_at', sixHoursAgo)

    // APPROVE-FIX-1 — an idea the owner is still looking at, or answered in the last two weeks, is not raised
    // again the next night (Sip's dead-stock card came back daily, each time a paid model call). A critical signal
    // is only held back while its card is still waiting.
    const { data: answered, error: answeredErr } = await supabaseAdmin
      .from('aria_actions')
      .select('payload, status')
      .eq('business_id', businessId)
      .eq('source', 'signal_engine')
      .in('status', ['pending', 'approved', 'ignored', 'dismissed'])
      .gte('created_at', new Date(Date.now() - 14 * 86_400_000).toISOString())
    if (answeredErr) console.error('[signal-runner] earlier ideas unread:', answeredErr.message)
    const waitingTypes = new Set<string>(), answeredTypes = new Set<string>()
    for (const a of answered ?? []) {
      const t = (a.payload as Record<string, unknown> | null)?.triggering_signals
      if (Array.isArray(t)) t.forEach(x => (a.status === 'pending' ? waitingTypes : answeredTypes).add(String(x)))
    }

    const firedTypes = new Set<string>()
    for (const a of recentActions ?? []) {
      const triggering = (a.payload as Record<string, unknown>)?.triggering_signals
      if (Array.isArray(triggering)) triggering.forEach(t => firedTypes.add(String(t)))
    }

    const newAlerts = alerts.filter(a => !firedTypes.has(a.signal_type) && !waitingTypes.has(a.signal_type)
      && (a.severity === 'critical' || !answeredTypes.has(a.signal_type)))
    if (newAlerts.length) await synthesizeFromSignals(businessId, newAlerts)
  }

  // Evaluate user-configured condition alerts (reads aria_condition_alerts via admin)
  let conditionsFired = 0
  try {
    conditionsFired = await checkConditionAlerts(businessId)
  } catch { /* non-fatal — don't let alert failure block signal reporting */ }

  return { signal_count: signals.length, alert_count: alerts.length + conditionsFired }
}
