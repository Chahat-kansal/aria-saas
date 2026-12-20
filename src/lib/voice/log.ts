import { supabaseAdmin } from '@/lib/supabase-admin'
import type { SpeechProviderId } from './types'
import { VOICE_RATES } from './pricing'

/**
 * VOICE-1 — EVERY SERVER SPEECH CALL LANDS IN THE COST LEDGER (aria_ai_calls), RULE 8 + RULE 11.
 *
 * Schema facts, read live 20 Dec 2026: `provider` is CHECK-constrained to a list that has no speech
 * vendor, so the row says provider='other' and names the vendor in `model_provider` (unconstrained).
 * `role` is CHECK-constrained; 'other' is in the list. `cost_tag` must match ^[a-z0-9][a-z0-9_:.-]{0,63}$.
 * `cost_usd_micros` must be ≥ 0 or NULL — NULL when the duration is unknown (GROUNDING-TEETH: an
 * unknown cost is not $0).
 *
 * Logging must never break the speech it records: a failed insert is reported to the server log
 * (RULE 7: never silently), and the caller's audio still goes out.
 */

export interface VoiceCallLog {
  businessId: string | null
  provider: SpeechProviderId | 'plivo'
  kind: 'stt' | 'tts' | 'token' | 'call' | 'test'
  model: string
  latencyMs: number
  success: boolean
  costMicros: number | null
  summary?: string | null
  error?: string | null
}

export function voiceModelFor(provider: SpeechProviderId | 'plivo', kind: VoiceCallLog['kind']): string {
  if (provider === 'plivo') return 'plivo-voice'
  const r = VOICE_RATES[provider]
  return kind === 'tts' ? r.ttsModel : r.sttModel
}

export function voiceLogRow(l: VoiceCallLog): Record<string, unknown> {
  return {
    business_id: l.businessId,
    agent_key: 'voice-' + l.kind,
    provider: 'other',
    model_provider: l.provider,
    model_id: l.model,
    role: 'other',
    input_tokens: 0,
    output_tokens: 0,
    latency_ms: Math.max(0, Math.round(l.latencyMs)),
    success: l.success,
    cost_usd_micros: l.costMicros,
    cost_usd_cents: l.costMicros === null ? null : Math.round(l.costMicros / 10_000),
    cost_tag: 'voice:' + l.kind,
    request_summary: l.summary ? l.summary.slice(0, 120) : null,
    error_message: l.error ? l.error.slice(0, 300) : null,
  }
}

export async function logVoiceCall(l: VoiceCallLog): Promise<void> {
  const { error } = await supabaseAdmin.from('aria_ai_calls').insert(voiceLogRow(l))
  if (error) console.error('[voice] aria_ai_calls insert failed (the speech itself still went out):', error.message)
}
