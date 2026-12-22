import type { SpeechProviderId, VoiceEnv } from './types'
import { PROVIDER_ENV, PROVIDER_ORDER, isConfigured, languageRouting, providerOrder } from './select'
import { monthlyPlivoEstimate, monthlySpeechEstimate, CAFE_ASSUMPTIONS, VOICE_PRICES_READ } from './pricing'
import { workingVoiceEnv, type VoiceHealth } from './health'
import { telephonyStatus, type TelephonyStatus } from './telephony/status'

/**
 * VOICE-1 — what the "Connect voice" card and the Ask client need to know. PRESENCE ONLY: an env var
 * is reported as set or not set. Never its value, a prefix, or a length.
 */

export const PROVIDER_INFO: Record<SpeechProviderId, { name: string; console: string; does: string; why: string }> = {
  deepgram: {
    name: 'Deepgram',
    console: 'https://console.deepgram.com/',
    does: 'Dictation (Nova-3) in English and all six staff languages · read-aloud in two Australian voices (Aura-2)',
    why: 'Recommended: cheapest all-round, Australian voices, every staff language for dictation',
  },
  azure: {
    name: 'Azure AI Speech',
    console: 'https://portal.azure.com/',
    does: 'Dictation and read-aloud, run in the Australia East region',
    why: 'Choose this if voice audio must stay in Australia — the only provider with an Australian region',
  },
  elevenlabs: {
    name: 'ElevenLabs',
    console: 'https://elevenlabs.io/app',
    does: 'Read-aloud in Punjabi, Arabic and every other staff language (Eleven v3) · English dictation',
    why: 'Add alongside Deepgram for Punjabi and Arabic read-aloud, which Deepgram does not have',
  },
}

export interface VoiceStatus {
  /** True when at least one server speech provider is live (and not switched off). */
  serverVoice: boolean
  forcedBrowser: boolean
  overrideIgnored: string | null
  order: SpeechProviderId[]
  providers: Array<{
    id: SpeechProviderId
    name: string
    connected: boolean
    /** GAPS-1 — the key is set but the provider refused it, so this provider is not used. */
    refused: boolean
    env: Array<{ name: string; set: boolean; required: boolean }>
    console: string
    does: string
    why: string
    monthlyEstimateUsd: { stt: number; tts: number; total: number; read: string }
  }>
  languages: ReturnType<typeof languageRouting>
  telephony: TelephonyStatus
  estimateBasis: string
  pricesRead: string
}

export function voiceStatus(env: VoiceEnv, health: Partial<Record<SpeechProviderId, VoiceHealth>> = {}): VoiceStatus {
  const working = workingVoiceEnv(env, health)
  const ord = providerOrder(working)
  const providers = PROVIDER_ORDER.map(id => {
    const est = monthlySpeechEstimate(id)
    return {
      id,
      name: PROVIDER_INFO[id].name,
      connected: isConfigured(working, id),
      refused: isConfigured(env, id) && !isConfigured(working, id),
      env: [
        ...PROVIDER_ENV[id].required.map(name => ({ name, set: !!env[name]?.trim(), required: true })),
        ...PROVIDER_ENV[id].optional.map(name => ({ name, set: !!env[name]?.trim(), required: false })),
      ],
      console: PROVIDER_INFO[id].console,
      does: PROVIDER_INFO[id].does,
      why: PROVIDER_INFO[id].why,
      monthlyEstimateUsd: { stt: est.sttUsd, tts: est.ttsUsd, total: est.totalUsd, read: est.read },
    }
  })
  return {
    serverVoice: ord.order.length > 0,
    forcedBrowser: ord.forcedBrowser,
    overrideIgnored: ord.overrideIgnored,
    order: ord.order,
    providers,
    languages: languageRouting(working),
    telephony: telephonyStatus(env, monthlyPlivoEstimate()),
    estimateBasis: 'Estimate for a typical café: ' + CAFE_ASSUMPTIONS.sttMinutesPerMonth + ' min/month of dictation, '
      + (CAFE_ASSUMPTIONS.ttsCharsPerMonth / 1000) + 'k characters/month read aloud, ' + CAFE_ASSUMPTIONS.callMinutesPerMonth
      + ' call minutes/month. USD list prices — an estimate, not an invoice. $0 while not connected.',
    pricesRead: VOICE_PRICES_READ,
  }
}
