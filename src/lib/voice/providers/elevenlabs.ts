import type {
  FetchLike, SpeechToText, StreamGrant, SynthesizeOptions, SynthesizeResult, TextToSpeech,
  TranscribeOptions, TranscribeResult, VoiceLanguage, VoiceOption,
} from '../types'
import { VoiceProviderError } from '../types'
import { STT_SUPPORT, TTS_SUPPORT, elevenLanguage } from '../languages'
import { safeProviderMessage, toStream } from './shared'

/**
 * VOICE-1 — ELEVENLABS ADAPTER: TTS (the Punjabi / Arabic fallback — Eleven v3 is the only TTS
 * researched with confirmed Punjabi) and Scribe STT.
 *
 * Read from ElevenLabs' docs on 20 Dec 2026:
 *   TTS    POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/stream   xi-api-key
 *          body {text, model_id, language_code?}; output_format query (default mp3_44100_128)
 *          model ids eleven_v3, eleven_flash_v2_5, eleven_multilingual_v2; language_code documented for v3
 *   STT    POST https://api.elevenlabs.io/v1/speech-to-text   multipart: file, model_id, language_code?
 *          → {text, words[]}; scribe_v3 succeeds scribe_v2 (both available)
 *   Token  POST https://api.elevenlabs.io/v1/single-use-token/realtime_scribe → {token}, 15 min, single use
 *
 * UNVERIFIED (stated, not guessed past): the voice_settings field for speed (not visible on the page
 * read — speed is therefore NOT sent); the GET /v1/voices response shape (read defensively); the
 * realtime Scribe socket URL and how the token rides on it; Scribe's own language list.
 */

const API = 'https://api.elevenlabs.io/v1'

/** The voice this repo already uses for social voiceovers (generate-voiceover/route.ts). */
export const ELEVENLABS_DEFAULT_VOICE = 'EXAVITQu4vr4xnSDxMaL'

/** English → the fast model; every staff language → Eleven v3 with an explicit language code. */
export function elevenModelFor(language: VoiceLanguage): { model_id: string; language_code: string | null } {
  if (language === 'en-AU') return { model_id: 'eleven_flash_v2_5', language_code: null }
  return { model_id: 'eleven_v3', language_code: elevenLanguage(language) }
}

export function elevenLabsStt(apiKey: string, fetchImpl: FetchLike = fetch): SpeechToText {
  return {
    id: 'elevenlabs',
    supports: (language: VoiceLanguage) => STT_SUPPORT.elevenlabs.has(language),

    async transcribe(audio: Uint8Array, opts: TranscribeOptions): Promise<TranscribeResult> {
      const form = new FormData()
      const type = opts.mimeType || 'application/octet-stream'
      form.append('file', new Blob([audio as unknown as BlobPart], { type }), 'speech' + extFor(type))
      form.append('model_id', 'scribe_v3')
      form.append('language_code', elevenLanguage(opts.language))
      const res = await fetchImpl(API + '/speech-to-text', { method: 'POST', headers: { 'xi-api-key': apiKey }, body: form })
      if (!res.ok) throw new VoiceProviderError('elevenlabs', res.status, await safeProviderMessage(res, 'ElevenLabs could not transcribe that'))
      const j = await res.json() as { text?: string; words?: Array<{ end?: number }> }
      const last = Array.isArray(j.words) && j.words.length > 0 ? Number(j.words[j.words.length - 1]?.end) : NaN
      return { text: (j.text ?? '').trim(), durationSec: Number.isFinite(last) ? last : null }
    },

    async streamGrant(): Promise<StreamGrant> {
      const res = await fetchImpl(API + '/single-use-token/realtime_scribe', { method: 'POST', headers: { 'xi-api-key': apiKey } })
      if (!res.ok) throw new VoiceProviderError('elevenlabs', res.status, await safeProviderMessage(res, 'ElevenLabs would not issue a token'))
      const j = await res.json() as { token?: string }
      if (!j.token) throw new VoiceProviderError('elevenlabs', 502, 'ElevenLabs returned no token')
      return {
        provider: 'elevenlabs',
        token: j.token,
        expiresInSec: 900,
        url: 'wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=scribe_v3_live',
        auth: { kind: 'query', param: 'token' },
        unverified: ['The realtime Scribe socket URL and the query-token form were not confirmed on the pages read 20 Dec 2026. The token (single use, 15 min) is verified.'],
      }
    },
  }
}

export function elevenLabsTts(apiKey: string, fetchImpl: FetchLike = fetch): TextToSpeech {
  let cache: { at: number; voices: Array<{ id: string; name: string }> } | null = null
  return {
    id: 'elevenlabs',
    supports: (language: VoiceLanguage) => TTS_SUPPORT.elevenlabs.has(language),

    async voices(language: VoiceLanguage): Promise<VoiceOption[]> {
      if (!cache || Date.now() - cache.at > 6 * 3600_000) {
        const res = await fetchImpl(API + '/voices', { headers: { 'xi-api-key': apiKey } })
        if (!res.ok) throw new VoiceProviderError('elevenlabs', res.status, await safeProviderMessage(res, 'ElevenLabs would not list voices'))
        const j = await res.json().catch(() => ({})) as { voices?: Array<{ voice_id?: unknown; name?: unknown }> }
        const voices = (Array.isArray(j.voices) ? j.voices : [])
          .filter(v => typeof v.voice_id === 'string')
          .map(v => ({ id: v.voice_id as string, name: typeof v.name === 'string' ? v.name : (v.voice_id as string) }))
        cache = { at: Date.now(), voices }
      }
      // ElevenLabs voices are multilingual on v3 — the same list serves every language.
      return cache.voices.map(v => ({ id: v.id, label: v.name, language }))
    },

    async synthesize(text: string, opts: SynthesizeOptions): Promise<SynthesizeResult> {
      const voice = opts.voice && /^[A-Za-z0-9]{10,40}$/.test(opts.voice) ? opts.voice : ELEVENLABS_DEFAULT_VOICE
      const { model_id, language_code } = elevenModelFor(opts.language)
      const body: Record<string, unknown> = { text, model_id }
      if (language_code) body.language_code = language_code
      const res = await fetchImpl(API + '/text-to-speech/' + encodeURIComponent(voice) + '/stream?output_format=mp3_44100_128', {
        method: 'POST',
        headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify(body),
      })
      if (!res.ok) throw new VoiceProviderError('elevenlabs', res.status, await safeProviderMessage(res, 'ElevenLabs could not speak that'))
      return { body: toStream(res), contentType: 'audio/mpeg', chars: text.length }
    },
  }
}

function extFor(mime: string): string {
  const m = mime.toLowerCase()
  if (m.includes('wav')) return '.wav'
  if (m.includes('ogg')) return '.ogg'
  if (m.includes('webm')) return '.webm'
  if (m.includes('mpeg') || m.includes('mp3')) return '.mp3'
  if (m.includes('mp4') || m.includes('m4a')) return '.m4a'
  return '.bin'
}
