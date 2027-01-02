import { supabaseAdmin } from '@/lib/supabase-admin'
import { recordEvent } from '@/lib/moat/recordEvent'
import { waitUntil } from '@vercel/functions'
import { learnFromAnswer } from '@/lib/aria/feedback/settled-rules'
import { auditDecisionAction } from '@/lib/owner-app/decisions'

/** One waiting decision, answered by its owner away from the app (a text with a code, or a signed link). False = somebody answered it first. The caller has checked who, and needsSignIn(). */
export async function answerDecision(a: { businessId: string; userId: string; row: Record<string, unknown>; yes: boolean; note: string; now?: Date }): Promise<boolean> {
  const now = a.now ?? new Date(), at = now.toISOString(), id = String(a.row.id), status = a.yes ? 'approved' : 'rejected', verb = a.yes ? 'approve' : 'decline'
  const { data, error } = await supabaseAdmin.from('aria_autopilot_actions')
    .update({ status, resolved_by: a.userId, resolved_at: at, ...(a.yes ? { approved_at: at } : {}), outcome_note: (a.yes ? 'Approved' : 'Declined') + ' ' + a.note })
    .eq('id', id).eq('business_id', a.businessId).eq('status', 'pending').select('id').maybeSingle()
  if (error) console.error('[decisions/answer] not saved:', error.message)
  if (error || !data) return false
  await auditDecisionAction({ business_id: a.businessId, actor_user_id: a.userId, decision_id: id, verb, before_status: 'pending', after_status: status })
  waitUntil(learnFromAnswer(a.businessId)) // M87
  const domain = (a.row.domain as string) ?? null, amount_cents = (a.row.amount_cents as number) ?? null
  await recordEvent({
    business_id: a.businessId, entity_type: 'decision', entity_id: id, event_type: a.yes ? 'approved' : 'declined', domain, amount_cents, actor: 'owner',
    payload_summary: { kind: (a.row.kind as string) ?? (a.row.action_type as string) ?? undefined, domain, amount_cents, decided_vs_proposed: false, latency_seconds: Math.round((now.getTime() - new Date(a.row.created_at as string).getTime()) / 1000) },
  })
  return true
}
