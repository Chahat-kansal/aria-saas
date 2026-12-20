/**
 * VOICE-1 PHASE 4 — the telephony contract. VOICE CALLS ONLY: SMS stays on ClickSend
 * (src/lib/clicksend.ts is the only SMS chokepoint, and nothing here sends SMS).
 *
 * Plivo is the one real adapter. Telnyx and Twilio implement the same interface as STUBS — they
 * report `available: false`, are never selected, and refuse to dial — so changing carrier later is
 * writing one adapter, not re-plumbing the call flow.
 */
export type TelephonyProviderId = 'plivo' | 'telnyx' | 'twilio'

export interface PlaceCallInput {
  from: string
  to: string
  answerUrl: string
  /** Seconds; the call is hung up by the carrier after this. */
  timeLimitSec: number
}

export interface PlaceCallResult {
  requestId: string
}

export interface WebhookInput {
  method: 'GET' | 'POST'
  /** The full URL the carrier called, scheme + host + path + query. */
  url: string
  params: Record<string, string>
  headers: { get(name: string): string | null }
}

export interface TelephonyProvider {
  readonly id: TelephonyProviderId
  /** False for stubs, and for Plivo without credentials. */
  readonly available: boolean
  verifyWebhook(input: WebhookInput): boolean
  placeCall(input: PlaceCallInput): Promise<PlaceCallResult>
}
