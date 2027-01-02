import { supabaseAdmin } from '@/lib/supabase-admin'
import { createDecision } from '@/lib/decisions/createDecision'
import type { TelephonyProvider } from './types'

/**
 * VOICE-1 PHASE 4 — OUTBOUND CALLS ARE AN APPROVAL-GATED ACTION. Three separate steps, three
 * separate people-decisions; no step implies the next:
 *
 *   1. PROPOSE  — the owner writes who to call and the exact words (the script). That becomes a
 *                 PENDING decision (aria_autopilot_actions, kind `voice_outbound_call`) through the
 *                 one decision choke point, createDecision(). Nothing dials. requires_stepup=true,
 *                 because calling a customer is customer contact (RULE 18).
 *   2. APPROVE  — in the existing Decisions queue (/api/owner/decisions), which only flips status.
 *   3. PLACE    — the owner taps "Place call" on an APPROVED decision. The row is CLAIMED atomically
 *                 (executed_at set only where status='approved' AND executed_at IS NULL) before
 *                 Plivo is called, so a double tap cannot dial twice. Success → status 'executed'.
 *                 Failure → the claim is released and the error recorded; the call can be retried.
 *
 * The words spoken are the owner's own script, stored on the row and read back verbatim by
 * /api/voice/plivo/outbound-answer. Aria never writes them.
 */

export const OUTBOUND_CALL_KIND = 'voice_outbound_call'
export const SCRIPT_MAX_CHARS = 600
export const OUTBOUND_TIME_LIMIT_SEC = 300

/** Digits only, 8–15 long (E.164 max). An AU local "04…" number is normalised to 61… */
export function normalisePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  let d = raw.replace(/\D/g, '')
  if (/^0[2-478]\d{8}$/.test(d)) d = '61' + d.slice(1)
  return d.length >= 8 && d.length <= 15 ? d : null
}

export function maskPhone(d: string): string {
  return d.length <= 4 ? d : '•••' + d.slice(-4)
}

export interface ProposeInput { businessId: string; to: unknown; script: unknown; purpose: unknown; /** ARIA-PHONE-9: she holds the conversation (outbound-talk.ts). */ talk?: boolean }

export async function proposeOutboundCall(i: ProposeInput): Promise<{ ok: true; id: string } | { ok: false; status: number; error: string }> {
  const to = normalisePhone(i.to)
  if (!to) return { ok: false, status: 400, error: 'A valid phone number is required' }
  const script = typeof i.script === 'string' ? i.script.replace(/\s+/g, ' ').trim() : ''
  if (!script) return { ok: false, status: 400, error: 'Write what the call should say' }
  if (script.length > SCRIPT_MAX_CHARS) return { ok: false, status: 400, error: 'Keep the script under ' + SCRIPT_MAX_CHARS + ' characters' }
  const purpose = typeof i.purpose === 'string' && i.purpose.trim() ? i.purpose.trim().slice(0, 80) : 'Phone call'
  const id = await createDecision({
    business_id: i.businessId,
    domain: 'growth',
    kind: OUTBOUND_CALL_KIND,
    category: 'voice',
    title: 'Place a call to ' + maskPhone(to) + ': ' + purpose,
    subtitle: i.talk ? 'Aria says she is your automated assistant, then: “' + script + '” She answers from those words only, agrees to nothing, and writes down what they say.' : 'Aria will say: “' + script.slice(0, 140) + (script.length > 140 ? '…' : '') + '”',
    payload: { to, script, purpose, ...(i.talk ? { talk: true } : {}) },
    requires_stepup: true,
    priority: 'routine',
    actor: 'owner',
  })
  if (!id) return { ok: false, status: 500, error: 'The call could not be queued for approval' }
  return { ok: true, id }
}

export type PlaceOutcome =
  | { ok: true; requestId: string }
  | { ok: false; status: number; error: string }

export async function placeApprovedCall(i: {
  businessId: string
  decisionId: string
  provider: TelephonyProvider
  from: string | undefined
  answerUrlFor: (decisionId: string) => string
}): Promise<PlaceOutcome> {
  if (!i.provider.available) return { ok: false, status: 503, error: 'Phone calls are not connected (Plivo)' }
  const from = normalisePhone(i.from)
  if (!from) return { ok: false, status: 503, error: 'PLIVO_FROM_NUMBER is not set' }

  const { data: row, error } = await supabaseAdmin
    .from('aria_autopilot_actions')
    .select('id, kind, status, executed_at, action_data')
    .eq('id', i.decisionId)
    .eq('business_id', i.businessId)
    .limit(1)
    .maybeSingle()
  if (error) return { ok: false, status: 500, error: 'Could not read the decision' }
  if (!row || row.kind !== OUTBOUND_CALL_KIND) return { ok: false, status: 404, error: 'Not found' }
  if (row.status !== 'approved') return { ok: false, status: 409, error: row.status === 'pending' ? 'Approve this call in Decisions first' : 'This call is ' + row.status }
  if (row.executed_at) return { ok: false, status: 409, error: 'This call has already been placed' }
  const to = normalisePhone((row.action_data as { to?: unknown } | null)?.to)
  if (!to) return { ok: false, status: 422, error: 'The approved call has no valid number' }

  // CLAIM — atomic: only one request can move executed_at from NULL.
  const now = new Date().toISOString()
  const { data: claimed, error: claimErr } = await supabaseAdmin
    .from('aria_autopilot_actions')
    .update({ executed_at: now })
    .eq('id', i.decisionId).eq('business_id', i.businessId).eq('status', 'approved').is('executed_at', null)
    .select('id')
    .maybeSingle()
  if (claimErr) return { ok: false, status: 500, error: 'Could not claim the call' }
  if (!claimed) return { ok: false, status: 409, error: 'This call has already been placed' }

  try {
    const r = await i.provider.placeCall({ from, to, answerUrl: i.answerUrlFor(i.decisionId), timeLimitSec: OUTBOUND_TIME_LIMIT_SEC })
    const { error: doneErr } = await supabaseAdmin
      .from('aria_autopilot_actions')
      .update({ status: 'executed', outcome_note: 'Call placed via Plivo (request ' + r.requestId + ')' })
      .eq('id', i.decisionId).eq('business_id', i.businessId)
    if (doneErr) console.error('[voice/outbound] call placed but status update failed:', doneErr.message)
    return { ok: true, requestId: r.requestId }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Plivo did not place the call'
    // Release the claim so the owner can retry; record why.
    const { error: relErr } = await supabaseAdmin
      .from('aria_autopilot_actions')
      .update({ executed_at: null, outcome_note: 'Call not placed: ' + msg.slice(0, 200) })
      .eq('id', i.decisionId).eq('business_id', i.businessId).eq('status', 'approved')
    if (relErr) console.error('[voice/outbound] claim release failed:', relErr.message)
    return { ok: false, status: 502, error: msg }
  }
}

export async function listOutboundCalls(businessId: string) {
  const { data, error } = await supabaseAdmin
    .from('aria_autopilot_actions')
    .select('id, title, description, status, executed_at, outcome_note, created_at, action_data')
    .eq('business_id', businessId)
    .eq('kind', OUTBOUND_CALL_KIND)
    .in('status', ['pending', 'approved', 'executed', 'rejected'])
    .order('created_at', { ascending: false })
    .limit(20)
  if (error) throw new Error('Could not list calls: ' + error.message)
  return (data ?? []).map(r => {
    const a = (r.action_data ?? {}) as { to?: string; purpose?: string }
    return {
      id: r.id as string, title: r.title as string, status: r.status as string,
      placed: !!r.executed_at, note: (r.outcome_note as string | null) ?? null,
      to: a.to ? maskPhone(a.to) : null, purpose: a.purpose ?? null, created_at: r.created_at as string,
    }
  })
}
