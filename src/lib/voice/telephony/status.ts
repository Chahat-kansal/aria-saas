import type { VoiceEnv } from '../types'
import { RECORDING_LEGAL_CONFIRMED, RECORDING_BLOCKED_REASON } from './recording-consent'

/**
 * VOICE-1 — telephony connection status, by env PRESENCE only (never a value).
 *
 * Plivo is the one real adapter (research: cheapest AU rates, free recording, streaming included).
 * Telnyx and Twilio are interface stubs for VOICE only — never selected, never dialled — so swapping
 * carrier later is an adapter, not a rewrite. SMS is NOT here: it stays on ClickSend.
 */

export const PLIVO_ENV = {
  required: ['PLIVO_AUTH_ID', 'PLIVO_AUTH_TOKEN'],
  /** JSON object: { "+61XXXXXXXXX": "<business uuid>" } — which Aria business answers each Plivo number. */
  optional: ['PLIVO_NUMBER_MAP', 'PLIVO_FROM_NUMBER'],
} as const

export interface TelephonyStatus {
  provider: 'plivo'
  connected: boolean
  env: Array<{ name: string; set: boolean; required: boolean }>
  console: string
  numbersMapped: number
  numberMapError: string | null
  outboundReady: boolean
  recording: { allowed: boolean; legalConfirmed: boolean; reason: string }
  stubs: Array<{ id: 'telnyx' | 'twilio'; note: string }>
  monthlyEstimateUsd: { total: number; excludesSpeechRecognition: true; read: string }
}

const set = (env: VoiceEnv, k: string) => typeof env[k] === 'string' && (env[k] as string).trim().length > 0

/** Parse PLIVO_NUMBER_MAP. Numbers are normalised to digits only, so "+61 3 9000 0000" matches "61390000000". */
export function parseNumberMap(raw: string | undefined): { map: Map<string, string>; error: string | null } {
  const map = new Map<string, string>()
  if (!raw || !raw.trim()) return { map, error: null }
  try {
    const j = JSON.parse(raw) as unknown
    if (!j || typeof j !== 'object' || Array.isArray(j)) return { map, error: 'PLIVO_NUMBER_MAP must be a JSON object of number → business id' }
    for (const [num, bid] of Object.entries(j as Record<string, unknown>)) {
      const digits = num.replace(/\D/g, '')
      if (digits && typeof bid === 'string' && /^[0-9a-f-]{36}$/i.test(bid)) map.set(digits, bid)
    }
    return { map, error: map.size === 0 ? 'PLIVO_NUMBER_MAP has no valid "number": "business-uuid" pairs' : null }
  } catch {
    return { map, error: 'PLIVO_NUMBER_MAP is not valid JSON' }
  }
}

export function telephonyStatus(env: VoiceEnv, estimate: { totalUsd: number; excludesSpeechRecognition: true; read: string }): TelephonyStatus {
  const connected = PLIVO_ENV.required.every(k => set(env, k))
  const nm = parseNumberMap(env.PLIVO_NUMBER_MAP)
  return {
    provider: 'plivo',
    connected,
    env: [
      ...PLIVO_ENV.required.map(name => ({ name, set: set(env, name), required: true })),
      ...PLIVO_ENV.optional.map(name => ({ name, set: set(env, name), required: false })),
    ],
    console: 'https://console.plivo.com/',
    numbersMapped: nm.map.size,
    numberMapError: nm.error,
    outboundReady: connected && set(env, 'PLIVO_FROM_NUMBER'),
    recording: { allowed: false, legalConfirmed: RECORDING_LEGAL_CONFIRMED, reason: RECORDING_BLOCKED_REASON },
    stubs: [
      { id: 'telnyx', note: 'Interface only — not selectable. Voice calls run on Plivo.' },
      { id: 'twilio', note: 'Interface only — not selectable. Voice calls run on Plivo; SMS stays on ClickSend.' },
    ],
    monthlyEstimateUsd: { total: estimate.totalUsd, excludesSpeechRecognition: true, read: estimate.read },
  }
}
