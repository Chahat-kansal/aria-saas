import type { SpeechProviderId, VoiceLanguage } from './types'

/**
 * VOICE-1 — WHICH PROVIDER SPEAKS / HEARS WHICH LANGUAGE, and where each fact came from.
 *
 * Every `true` below is a documented fact read on the date given (research notes
 * `voice_providers.md`, 18–20 Dec 2026, plus the docs fetched during VOICE-1 on 20 Dec 2026).
 * A language whose support was NOT confirmed is `false` — the layer then falls back (ElevenLabs, or
 * the browser) instead of sending audio to a provider that may mangle it. An honest "not
 * supported here" beats a confident wrong transcript.
 */

export const VOICE_LANGUAGES: ReadonlyArray<{ code: VoiceLanguage; label: string; bcp47: string }> = [
  { code: 'en-AU', label: 'English (Australia)', bcp47: 'en-AU' },
  { code: 'hi', label: 'Hindi', bcp47: 'hi-IN' },
  { code: 'pa', label: 'Punjabi', bcp47: 'pa-IN' },
  { code: 'zh', label: 'Chinese (Mandarin)', bcp47: 'zh-CN' },
  { code: 'vi', label: 'Vietnamese', bcp47: 'vi-VN' },
  { code: 'ar', label: 'Arabic', bcp47: 'ar-SA' },
  { code: 'ko', label: 'Korean', bcp47: 'ko-KR' },
]

export const DEFAULT_VOICE_LANGUAGE: VoiceLanguage = 'en-AU'

export function isVoiceLanguage(v: unknown): v is VoiceLanguage {
  return typeof v === 'string' && VOICE_LANGUAGES.some(l => l.code === v)
}

export function bcp47(lang: VoiceLanguage): string {
  return VOICE_LANGUAGES.find(l => l.code === lang)?.bcp47 ?? 'en-AU'
}

/**
 * STT support. Deepgram Nova-3: en-AU, hi, pa (monolingual), zh, vi, ar, ko (models-overview,
 * read 19 Dec). Azure real-time STT: en-AU, pa-IN, hi-IN, zh-CN, vi-VN, ko-KR, ar-SA
 * (language-support, read 19–20 Dec). ElevenLabs Scribe: auto-detects language, but its language
 * list was NOT checked — so only en-AU is claimed, and other languages are passed as a hint only
 * when ElevenLabs is the sole STT provider (see `select.ts`).
 */
export const STT_SUPPORT: Record<SpeechProviderId, ReadonlySet<VoiceLanguage>> = {
  deepgram: new Set<VoiceLanguage>(['en-AU', 'hi', 'pa', 'zh', 'vi', 'ar', 'ko']),
  azure: new Set<VoiceLanguage>(['en-AU', 'hi', 'pa', 'zh', 'vi', 'ar', 'ko']),
  elevenlabs: new Set<VoiceLanguage>(['en-AU']),
}

/**
 * TTS support. Deepgram Aura-2: English (incl. two en-AU voices) plus European languages and
 * Japanese — none of the staff languages (tts-models, read 20 Dec). ElevenLabs Eleven v3: hi, pa,
 * zh, vi, ar, ko — the only TTS here with confirmed Punjabi (models page, read 20 Dec). Azure Neural
 * TTS: per-locale voice names were NOT verified, so the Azure adapter reads its LIVE voice list and
 * reports a language unsupported when that list has no voice for it — the static set below is
 * what the adapter may *try*, not a promise.
 */
export const TTS_SUPPORT: Record<SpeechProviderId, ReadonlySet<VoiceLanguage>> = {
  deepgram: new Set<VoiceLanguage>(['en-AU']),
  azure: new Set<VoiceLanguage>(['en-AU', 'hi', 'zh', 'vi', 'ar', 'ko']),
  elevenlabs: new Set<VoiceLanguage>(['en-AU', 'hi', 'pa', 'zh', 'vi', 'ar', 'ko']),
}

/** Deepgram's `language` query value for Nova-3. */
export function deepgramLanguage(lang: VoiceLanguage): string {
  return lang === 'en-AU' ? 'en-AU' : lang
}

/** ElevenLabs `language_code` (ISO-639-1). */
export function elevenLanguage(lang: VoiceLanguage): string {
  return lang === 'en-AU' ? 'en' : lang
}
