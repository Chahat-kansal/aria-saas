import type {
  FetchLike, SpeechToText, StreamGrant, SynthesizeOptions, SynthesizeResult, TextToSpeech,
  TranscribeOptions, TranscribeResult, VoiceLanguage, VoiceOption,
} from '../types'
import { VoiceProviderError } from '../types'
import { STT_SUPPORT, TTS_SUPPORT, deepgramLanguage } from '../languages'
import { clampSpeed, safeProviderMessage, toStream } from './shared'

/**
 * VOICE-1 — DEEPGRAM ADAPTER: Nova-3 speech-to-text, Aura-2 text-to-speech.
 *
 * Request shapes read from Deepgram's API reference on 20 Dec 2026:
 *   STT  POST https://api.deepgram.com/v1/listen?model=nova-3&language=…   Authorization: Token <key>
 *        transcript at results.channels[0].alternatives[0].transcript; metadata.duration (seconds)
 *   TTS  POST https://api.deepgram.com/v1/speak?model=aura-2-…-en           body {"text": …}
 *        2,000-character limit per request (413 beyond) · speed 0.7–1.5 · encoding/container/sample_rate
 *   Grant POST https://api.deepgram.com/v1/auth/grant  body {ttl_seconds 1–3600}  → {access_token, expires_in}
 *
 * UNVERIFIED in this pass (stated, not guessed past):
 *   - the raw-audio Content-Type for /v1/listen (the page shows only the JSON {url} body). We send
 *     the recording's own MIME type, which is Deepgram's long-standing behaviour.
 *   - how a browser presents a /v1/auth/grant JWT on the streaming socket. The documented socket
 *     form is `['token', <api key>]`; `['bearer', <jwt>]` is NOT on the page we read.
 */

const API = 'https://api.deepgram.com/v1'

/** The two Aura-2 Australian voices (tts-models, read 20 Dec 2026). Theia first — the default. */
export const DEEPGRAM_AU_VOICES: VoiceOption[] = [
  { id: 'aura-2-theia-en', label: 'Theia — Australian, feminine', language: 'en-AU' },
  { id: 'aura-2-hyperion-en', label: 'Hyperion — Australian, masculine', language: 'en-AU' },
]

export const DEEPGRAM_TTS_MAX_CHARS = 2000

export function deepgramStt(apiKey: string, fetchImpl: FetchLike = fetch): SpeechToText {
  const auth = { Authorization: 'Token ' + apiKey }

  return {
    id: 'deepgram',

    supports(language: VoiceLanguage) {
      return STT_SUPPORT.deepgram.has(language)
    },

    async transcribe(audio: Uint8Array, opts: TranscribeOptions): Promise<TranscribeResult> {
      const q = new URLSearchParams({
        model: 'nova-3',
        language: deepgramLanguage(opts.language),
        smart_format: 'true',
        punctuate: 'true',
      })
      const res = await fetchImpl(API + '/listen?' + q.toString(), {
        method: 'POST',
        headers: { ...auth, 'Content-Type': opts.mimeType || 'application/octet-stream' },
        body: audio as unknown as BodyInit,
      })
      if (!res.ok) throw new VoiceProviderError('deepgram', res.status, await safeProviderMessage(res, 'Deepgram could not transcribe that'))
      const j = await res.json() as {
        metadata?: { duration?: number }
        results?: { channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> }
      }
      const text = j.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? ''
      const d = Number(j.metadata?.duration)
      return { text: text.trim(), durationSec: Number.isFinite(d) ? d : null }
    },

    async streamGrant(language: VoiceLanguage): Promise<StreamGrant> {
      const res = await fetchImpl(API + '/auth/grant', {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl_seconds: 60 }),
      })
      if (!res.ok) throw new VoiceProviderError('deepgram', res.status, await safeProviderMessage(res, 'Deepgram would not issue a temporary token'))
      const j = await res.json() as { access_token?: string; expires_in?: number }
      if (!j.access_token) throw new VoiceProviderError('deepgram', 502, 'Deepgram returned no token')
      const q = new URLSearchParams({ model: 'nova-3', language: deepgramLanguage(language), smart_format: 'true', interim_results: 'true' })
      return {
        provider: 'deepgram',
        token: j.access_token,
        expiresInSec: Number.isFinite(Number(j.expires_in)) ? Number(j.expires_in) : 60,
        url: 'wss://api.deepgram.com/v1/listen?' + q.toString(),
        auth: { kind: 'subprotocol', scheme: 'bearer' },
        unverified: ["Deepgram's docs show the socket subprotocol as ['token', <api key>]; presenting a temporary JWT as ['bearer', <jwt>] was not confirmed on the pages read 20 Dec 2026."],
      }
    },
  }
}

export function deepgramTts(apiKey: string, fetchImpl: FetchLike = fetch): TextToSpeech {
  const auth = { Authorization: 'Token ' + apiKey }

  return {
    id: 'deepgram',

    supports(language: VoiceLanguage) {
      return TTS_SUPPORT.deepgram.has(language)
    },

    async voices(language: VoiceLanguage): Promise<VoiceOption[]> {
      return language === 'en-AU' ? DEEPGRAM_AU_VOICES : []
    },

    async synthesize(text: string, opts: SynthesizeOptions): Promise<SynthesizeResult> {
      const clipped = text.slice(0, DEEPGRAM_TTS_MAX_CHARS)
      const voice = opts.voice && opts.voice.startsWith('aura-2-') ? opts.voice : DEEPGRAM_AU_VOICES[0].id
      const q = new URLSearchParams({ model: voice })
      const speed = clampSpeed(opts.speed)
      if (speed !== 1) q.set('speed', String(speed))
      let contentType = 'audio/mpeg'
      if (opts.purpose === 'test') {
        // 16 kHz WAV, readable by every STT adapter here (Azure's short-audio REST takes WAV/PCM 16k).
        q.set('encoding', 'linear16'); q.set('container', 'wav'); q.set('sample_rate', '16000')
        contentType = 'audio/wav'
      } else {
        q.set('encoding', 'mp3')
      }
      const res = await fetchImpl(API + '/speak?' + q.toString(), {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clipped }),
      })
      if (!res.ok || !res.body) throw new VoiceProviderError('deepgram', res.status, await safeProviderMessage(res, 'Deepgram could not speak that'))
      return { body: toStream(res), contentType, chars: clipped.length }
    },
  }
}
