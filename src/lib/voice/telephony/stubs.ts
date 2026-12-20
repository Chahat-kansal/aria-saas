import { VoiceProviderError } from '../types'
import type { TelephonyProvider } from './types'

/**
 * VOICE-1 PHASE 4 — Telnyx and Twilio VOICE interface stubs. Deliberately NOT implementations:
 * the research picked Plivo (cheaper on every AU line, free recording, streaming included), and a
 * half-built second carrier is worse than an honest "not available". They exist so the call flow is
 * written against TelephonyProvider, not against Plivo. Never selected; never dial; never verify a
 * webhook. Twilio is also retired for SMS here (api/twilio/webhook → 410); SMS stays on ClickSend.
 */
function stub(id: 'telnyx' | 'twilio'): TelephonyProvider {
  return {
    id,
    available: false,
    verifyWebhook: () => false,
    placeCall: async () => { throw new VoiceProviderError('plivo', 501, id + ' voice is an interface stub — calls run on Plivo') },
  }
}
export const telnyxProvider = (): TelephonyProvider => stub('telnyx')
export const twilioProvider = (): TelephonyProvider => stub('twilio')
