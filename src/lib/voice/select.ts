import type { FetchLike, SpeechProviderId, SpeechToText, TextToSpeech, VoiceEnv, VoiceLanguage } from './types'
import { deepgramStt, deepgramTts } from './providers/deepgram'
import { azureStt, azureTts } from './providers/azure'
import { elevenLabsStt, elevenLabsTts } from './providers/elevenlabs'
import { STT_SUPPORT, TTS_SUPPORT, VOICE_LANGUAGES } from './languages'

/**
 * VOICE-1 PHASE 1 — PROVIDER SELECTION BY ENVIRONMENT PRESENCE.
 *
 * "Connect the account and that's it": the founder pastes a key into Vercel and the layer starts
 * using it on the next deploy. Nothing else to switch on.
 *
 *   1. VOICE_PROVIDER (optional) — `deepgram` | `azure` | `elevenlabs` puts that provider first, if
 *      it is configured. `browser` forces today's browser speech even with keys present (the
 *      off-switch). Any other value, or a provider whose key is missing, is ignored and reported.
 *   2. Otherwise the first configured of: Deepgram (DEEPGRAM_API_KEY) → Azure (AZURE_SPEECH_KEY +
 *      AZURE_SPEECH_REGION) → ElevenLabs (ELEVENLABS_API_KEY).
 *   3. Per language, the first provider in that order that SUPPORTS it (languages.ts). So with
 *      Deepgram + ElevenLabs connected, English is Deepgram and Punjabi TTS is ElevenLabs.
 *   4. Nothing configured, or no configured provider supports the language → `null`: the caller
 *      keeps the existing browser path. That is the inert default, and nothing changes for users.
 *
 * Only PRESENCE is read here. A key's value never leaves this module except into the adapter's
 * own Authorization header.
 */

export const PROVIDER_ORDER: readonly SpeechProviderId[] = ['deepgram', 'azure', 'elevenlabs']

export const PROVIDER_ENV: Record<SpeechProviderId, { required: string[]; optional: string[] }> = {
  deepgram: { required: ['DEEPGRAM_API_KEY'], optional: [] },
  azure: { required: ['AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION'], optional: ['AZURE_SPEECH_ENDPOINT'] },
  elevenlabs: { required: ['ELEVENLABS_API_KEY'], optional: [] },
}

const has = (env: VoiceEnv, k: string) => typeof env[k] === 'string' && (env[k] as string).trim().length > 0

export function isConfigured(env: VoiceEnv, p: SpeechProviderId): boolean {
  return PROVIDER_ENV[p].required.every(k => has(env, k))
}

export interface ProviderOrder {
  order: SpeechProviderId[]
  /** True when VOICE_PROVIDER=browser switched server speech off. */
  forcedBrowser: boolean
  /** Why VOICE_PROVIDER was ignored, if it was. */
  overrideIgnored: string | null
}

export function providerOrder(env: VoiceEnv): ProviderOrder {
  const raw = (env.VOICE_PROVIDER ?? '').trim().toLowerCase()
  if (raw === 'browser' || raw === 'none' || raw === 'off') return { order: [], forcedBrowser: true, overrideIgnored: null }
  const configured = PROVIDER_ORDER.filter(p => isConfigured(env, p))
  let overrideIgnored: string | null = null
  if (raw) {
    if (!(PROVIDER_ORDER as readonly string[]).includes(raw)) {
      overrideIgnored = 'VOICE_PROVIDER="' + raw + '" is not a known provider (deepgram, azure, elevenlabs or browser)'
    } else if (!configured.includes(raw as SpeechProviderId)) {
      overrideIgnored = 'VOICE_PROVIDER="' + raw + '" is set but its key is missing: ' + PROVIDER_ENV[raw as SpeechProviderId].required.join(' + ')
    } else {
      return { order: [raw as SpeechProviderId, ...configured.filter(p => p !== raw)], forcedBrowser: false, overrideIgnored: null }
    }
  }
  return { order: configured, forcedBrowser: false, overrideIgnored }
}

export function sttProviderFor(env: VoiceEnv, language: VoiceLanguage): SpeechProviderId | null {
  return providerOrder(env).order.find(p => STT_SUPPORT[p].has(language)) ?? null
}

export function ttsProviderFor(env: VoiceEnv, language: VoiceLanguage): SpeechProviderId | null {
  return providerOrder(env).order.find(p => TTS_SUPPORT[p].has(language)) ?? null
}

export function makeStt(env: VoiceEnv, p: SpeechProviderId, fetchImpl?: FetchLike): SpeechToText {
  if (p === 'deepgram') return deepgramStt(env.DEEPGRAM_API_KEY as string, fetchImpl)
  if (p === 'azure') return azureStt({ key: env.AZURE_SPEECH_KEY as string, region: env.AZURE_SPEECH_REGION as string, endpoint: env.AZURE_SPEECH_ENDPOINT }, fetchImpl)
  return elevenLabsStt(env.ELEVENLABS_API_KEY as string, fetchImpl)
}

export function makeTts(env: VoiceEnv, p: SpeechProviderId, fetchImpl?: FetchLike): TextToSpeech {
  if (p === 'deepgram') return deepgramTts(env.DEEPGRAM_API_KEY as string, fetchImpl)
  if (p === 'azure') return azureTts({ key: env.AZURE_SPEECH_KEY as string, region: env.AZURE_SPEECH_REGION as string, endpoint: env.AZURE_SPEECH_ENDPOINT }, fetchImpl)
  return elevenLabsTts(env.ELEVENLABS_API_KEY as string, fetchImpl)
}

/** The configured STT for a language, or null → keep the browser path. */
export function selectStt(env: VoiceEnv, language: VoiceLanguage, fetchImpl?: FetchLike): SpeechToText | null {
  const p = sttProviderFor(env, language)
  return p ? makeStt(env, p, fetchImpl) : null
}

/** The configured TTS for a language, or null → keep the browser path. */
export function selectTts(env: VoiceEnv, language: VoiceLanguage, fetchImpl?: FetchLike): TextToSpeech | null {
  const p = ttsProviderFor(env, language)
  return p ? makeTts(env, p, fetchImpl) : null
}

/** Per-language routing, for the settings card and the client's capability check. */
export function languageRouting(env: VoiceEnv): Array<{ language: VoiceLanguage; label: string; stt: SpeechProviderId | null; tts: SpeechProviderId | null }> {
  return VOICE_LANGUAGES.map(l => ({ language: l.code, label: l.label, stt: sttProviderFor(env, l.code), tts: ttsProviderFor(env, l.code) }))
}
