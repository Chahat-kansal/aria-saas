import type { SpeechProviderId } from './types'

/**
 * VOICE-1 — VOICE PRICES, DATED, AND THE MONTHLY ESTIMATES THE "CONNECT VOICE" CARD SHOWS (RULE 11).
 *
 * Every rate is a USD pay-as-you-go LIST price copied from the research notes
 * (`voice_providers.md`), which read each provider's official page or API on the date in `read`.
 * These are ESTIMATES of what a provider will bill. The ledger row each call writes
 * (aria_ai_calls.cost_usd_micros, see log.ts) is computed from the same rates — it is a list-price
 * estimate, not the provider's invoice, and the card says so.
 *
 * Inert = $0: with no key configured nothing is called and nothing is billed.
 */

export const VOICE_PRICES_READ = '18–20 Dec 2026'

export const VOICE_RATES = {
  deepgram: {
    read: '18–19 Dec 2026 · deepgram.com/pricing',
    sttBatchPerMin: 0.0043,       // Nova-3 pre-recorded, monolingual
    sttStreamPerMin: 0.0048,      // Nova-3 streaming, monolingual
    ttsPer1kChars: 0.030,         // Aura-2
    sttModel: 'nova-3',
    ttsModel: 'aura-2',
  },
  azure: {
    read: '20 Dec 2026 · Azure Retail Prices API, region australiaeast',
    sttBatchPerMin: 1.00 / 60,    // real-time S1 $1.00/hr — short-audio REST assumed to bill as real-time (UNVERIFIED mapping)
    sttStreamPerMin: 1.00 / 60,
    ttsPer1kChars: 0.015,         // Neural TTS $15 / 1M chars
    sttModel: 'azure-stt-s1',
    ttsModel: 'azure-neural-tts',
  },
  elevenlabs: {
    read: '19 Dec 2026 · elevenlabs.io/pricing/api',
    sttBatchPerMin: 0.20 / 60,    // Scribe batch $0.20/hr
    sttStreamPerMin: 0.22 / 60,   // Scribe Live $0.22/hr
    ttsPer1kChars: 0.04,          // Flash (English); Eleven v3 is 0.08
    ttsPer1kCharsMultilingual: 0.08,
    sttModel: 'scribe_v3',
    ttsModel: 'eleven_flash_v2_5',
  },
} as const

export const PLIVO_RATES = {
  read: 'rates "as of May 2026", read 19 Dec 2026 · plivo.com/voice/pricing/au',
  numberPerMonth: 2.50,
  inboundLocalPerMin: 0.0055,
  inboundMobilePerMin: 0.0075,
  outboundLandlinePerMin: 0.0230,
  outboundMobilePerMin: 0.0730,
  recordingPerMin: 0,
  /** Plivo bills GetInput speech recognition separately (BilledAmount); the rate was not researched. */
  speechRecognitionPerMin: null as number | null,
} as const

/** The café the research priced (voice_providers.md §2). Stated assumptions, not measurements. */
export const CAFE_ASSUMPTIONS = {
  sttMinutesPerMonth: 600,     // 20 min/day of dictation
  ttsCharsPerMonth: 270_000,   // 10 min/day read aloud × ~900 chars/min
  callMinutesPerMonth: 130,    // 30 min/week of calls
  inboundShare: 0.7,           // 91 min inbound (local), 39 min outbound to mobiles
} as const

export const MICROS_PER_USD = 1_000_000

export function sttCostMicros(p: SpeechProviderId, seconds: number | null, mode: 'batch' | 'stream' = 'batch'): number | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return null
  const r = VOICE_RATES[p]
  const perMin = mode === 'stream' ? r.sttStreamPerMin : r.sttBatchPerMin
  return Math.round((seconds / 60) * perMin * MICROS_PER_USD)
}

export function ttsCostMicros(p: SpeechProviderId, chars: number, multilingual = false): number {
  const r = VOICE_RATES[p]
  const per1k = p === 'elevenlabs' && multilingual ? VOICE_RATES.elevenlabs.ttsPer1kCharsMultilingual : r.ttsPer1kChars
  return Math.round((Math.max(0, chars) / 1000) * per1k * MICROS_PER_USD)
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Monthly USD for the assumed café, per speech provider, for dictation + read-aloud. */
export function monthlySpeechEstimate(p: SpeechProviderId): { sttUsd: number; ttsUsd: number; totalUsd: number; read: string } {
  const r = VOICE_RATES[p]
  const sttUsd = round2(CAFE_ASSUMPTIONS.sttMinutesPerMonth * r.sttBatchPerMin)
  const ttsUsd = round2((CAFE_ASSUMPTIONS.ttsCharsPerMonth / 1000) * r.ttsPer1kChars)
  return { sttUsd, ttsUsd, totalUsd: round2(sttUsd + ttsUsd), read: r.read }
}

/** Monthly USD for the assumed café's phone line on Plivo. Speech-recognition charges are unknown. */
export function monthlyPlivoEstimate(): { totalUsd: number; excludesSpeechRecognition: true; read: string } {
  const inbound = CAFE_ASSUMPTIONS.callMinutesPerMonth * CAFE_ASSUMPTIONS.inboundShare
  const outbound = CAFE_ASSUMPTIONS.callMinutesPerMonth - inbound
  const totalUsd = round2(PLIVO_RATES.numberPerMonth + inbound * PLIVO_RATES.inboundLocalPerMin + outbound * PLIVO_RATES.outboundMobilePerMin)
  return { totalUsd, excludesSpeechRecognition: true, read: PLIVO_RATES.read }
}
