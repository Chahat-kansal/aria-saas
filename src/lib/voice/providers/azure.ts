import type {
  FetchLike, SpeechToText, StreamGrant, SynthesizeOptions, SynthesizeResult, TextToSpeech,
  TranscribeOptions, TranscribeResult, VoiceLanguage, VoiceOption,
} from '../types'
import { VoiceProviderError } from '../types'
import { STT_SUPPORT, TTS_SUPPORT, bcp47 } from '../languages'
import { clampSpeed, safeProviderMessage, toStream, xmlEscape } from './shared'

/**
 * VOICE-1 — AZURE AI SPEECH ADAPTER (region `australiaeast` by default: the only provider researched
 * with a confirmed in-Australia speech region).
 *
 * Read from Microsoft Learn on 20 Dec 2026:
 *   STT short audio  POST <host>/…/recognition/conversation/cognitiveservices/v1?language=xx-XX&format=simple
 *                    Ocp-Apim-Subscription-Key · Content-Type `audio/wav; codecs=audio/pcm; samplerate=16000`
 *                    or `audio/ogg; codecs=opus` · ≤ 60 s of audio · {RecognitionStatus, DisplayText, Duration}
 *                    Duration is in 100-ns ticks.
 *   TTS              POST https://{region}.tts.speech.microsoft.com/cognitiveservices/v1
 *                    Content-Type application/ssml+xml · X-Microsoft-OutputFormat · User-Agent (<255 chars)
 *   Token            POST https://{region}.api.cognitive.microsoft.com/sts/v1.0/issueToken  → 10-minute token
 *
 * When AZURE_SPEECH_ENDPOINT (a resource's custom domain, https://<name>.cognitiveservices.azure.com)
 * is set, STT and the token use the VERIFIED resource-domain paths. Without it:
 *   - UNVERIFIED: the regional STT host `https://{region}.stt.speech.microsoft.com/speech/…` (the page
 *     read shows only the resource-domain form).
 *   - UNVERIFIED: the voice list `GET https://{region}.tts.speech.microsoft.com/cognitiveservices/voices/list`
 *     and its field names — read defensively; a missing list means "no Azure voice for this
 *     language", never an invented voice name.
 *   - UNVERIFIED: the `riff-16khz-16bit-mono-pcm` output format (used only by the round-trip test).
 */

const USER_AGENT = 'aria-os-voice'

export interface AzureConfig { key: string; region: string; endpoint?: string | null }

function hosts(cfg: AzureConfig) {
  const region = cfg.region.trim().toLowerCase()
  const ep = cfg.endpoint?.trim().replace(/\/+$/, '') || null
  return {
    stt: ep ? ep + '/stt/speech/recognition/conversation/cognitiveservices/v1'
      : 'https://' + region + '.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1',
    token: ep ? ep + '/sts/v1.0/issueToken' : 'https://' + region + '.api.cognitive.microsoft.com/sts/v1.0/issueToken',
    tts: 'https://' + region + '.tts.speech.microsoft.com/cognitiveservices/v1',
    voices: 'https://' + region + '.tts.speech.microsoft.com/cognitiveservices/voices/list',
    wss: 'wss://' + region + '.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1',
    region,
  }
}

/** Azure accepts exactly two recording formats on the short-audio REST API. */
export function azureContentType(mime: string): string | null {
  const m = (mime || '').toLowerCase()
  if (m.includes('wav') || m.includes('pcm')) return 'audio/wav; codecs=audio/pcm; samplerate=16000'
  if (m.includes('ogg')) return 'audio/ogg; codecs=opus'
  return null
}

export function azureStt(cfg: AzureConfig, fetchImpl: FetchLike = fetch): SpeechToText {
  const h = hosts(cfg)
  return {
    id: 'azure',
    supports: (language: VoiceLanguage) => STT_SUPPORT.azure.has(language),

    async transcribe(audio: Uint8Array, opts: TranscribeOptions): Promise<TranscribeResult> {
      const ct = azureContentType(opts.mimeType)
      if (!ct) throw new VoiceProviderError('azure', 415, 'Azure Speech accepts 16 kHz WAV or OGG/Opus only; this recording was ' + (opts.mimeType || 'unlabelled'))
      const q = new URLSearchParams({ language: bcp47(opts.language), format: 'simple' })
      const res = await fetchImpl(h.stt + '?' + q.toString(), {
        method: 'POST',
        headers: { 'Ocp-Apim-Subscription-Key': cfg.key, 'Content-Type': ct, Accept: 'application/json' },
        body: audio as unknown as BodyInit,
      })
      if (!res.ok) throw new VoiceProviderError('azure', res.status, await safeProviderMessage(res, 'Azure Speech could not transcribe that'))
      const j = await res.json() as { RecognitionStatus?: string; DisplayText?: string; Duration?: number }
      const ticks = Number(j.Duration)
      const durationSec = Number.isFinite(ticks) ? ticks / 10_000_000 : null
      // NoMatch / InitialSilenceTimeout are honest "heard nothing", not errors.
      if (j.RecognitionStatus && j.RecognitionStatus !== 'Success') return { text: '', durationSec }
      return { text: (j.DisplayText ?? '').trim(), durationSec }
    },

    async streamGrant(language: VoiceLanguage): Promise<StreamGrant> {
      const res = await fetchImpl(h.token, {
        method: 'POST',
        headers: { 'Ocp-Apim-Subscription-Key': cfg.key, 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': '0' },
      })
      if (!res.ok) throw new VoiceProviderError('azure', res.status, await safeProviderMessage(res, 'Azure would not issue a token'))
      const token = (await res.text()).trim()
      if (!token) throw new VoiceProviderError('azure', 502, 'Azure returned no token')
      return {
        provider: 'azure',
        token,
        expiresInSec: 540, // documented 10-minute life; reuse for at most 9
        url: h.wss + '?' + new URLSearchParams({ language: bcp47(language) }).toString(),
        auth: { kind: 'query', param: 'Authorization' },
        unverified: ['Azure streaming normally goes through the Speech SDK; the raw socket URL and query-token form were not confirmed on the pages read 20 Dec 2026. The token itself (issueToken, 10 min) is verified.'],
      }
    },
  }
}

interface AzureVoiceRow { ShortName?: string; LocalName?: string; DisplayName?: string; Gender?: string; Locale?: string; VoiceType?: string }

export function azureTts(cfg: AzureConfig, fetchImpl: FetchLike = fetch): TextToSpeech {
  const h = hosts(cfg)
  let cache: { at: number; rows: AzureVoiceRow[] } | null = null

  async function list(): Promise<AzureVoiceRow[]> {
    if (cache && Date.now() - cache.at < 6 * 3600_000) return cache.rows
    const res = await fetchImpl(h.voices, { headers: { 'Ocp-Apim-Subscription-Key': cfg.key } })
    if (!res.ok) throw new VoiceProviderError('azure', res.status, await safeProviderMessage(res, 'Azure would not list its voices'))
    const rows = await res.json().catch(() => []) as unknown
    const arr = Array.isArray(rows) ? rows as AzureVoiceRow[] : []
    cache = { at: Date.now(), rows: arr }
    return arr
  }

  async function voicesFor(language: VoiceLanguage): Promise<VoiceOption[]> {
    const loc = bcp47(language).toLowerCase()
    const rows = await list()
    return rows
      .filter(r => typeof r.ShortName === 'string' && (r.Locale ?? '').toLowerCase() === loc && (!r.VoiceType || /neural/i.test(r.VoiceType)))
      .map(r => ({
        id: r.ShortName as string,
        label: (r.LocalName || r.DisplayName || r.ShortName) + (r.Gender ? ' — ' + r.Gender.toLowerCase() : ''),
        language,
      }))
  }

  return {
    id: 'azure',
    supports: (language: VoiceLanguage) => TTS_SUPPORT.azure.has(language),
    voices: voicesFor,

    async synthesize(text: string, opts: SynthesizeOptions): Promise<SynthesizeResult> {
      const loc = bcp47(opts.language)
      let voice = opts.voice && /^[a-z]{2,3}-[A-Z]{2}-/.test(opts.voice) && opts.voice.toLowerCase().startsWith(loc.toLowerCase()) ? opts.voice : null
      if (!voice) {
        const vs = await voicesFor(opts.language)
        voice = vs[0]?.id ?? null
      }
      if (!voice) throw new VoiceProviderError('azure', 404, 'Azure has no neural voice listed for ' + loc + ' in region ' + h.region)
      const speed = clampSpeed(opts.speed)
      const pct = Math.round((speed - 1) * 100)
      const rate = (pct >= 0 ? '+' : '') + pct + '%'
      const ssml = "<speak version='1.0' xml:lang='" + loc + "'><voice name='" + xmlEscape(voice) + "'><prosody rate='" + rate + "'>"
        + xmlEscape(text) + '</prosody></voice></speak>'
      const format = opts.purpose === 'test' ? 'riff-16khz-16bit-mono-pcm' : 'audio-24khz-48kbitrate-mono-mp3'
      const res = await fetchImpl(h.tts, {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': cfg.key,
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': format,
          'User-Agent': USER_AGENT,
        },
        body: ssml,
      })
      if (!res.ok) throw new VoiceProviderError('azure', res.status, await safeProviderMessage(res, 'Azure could not speak that'))
      return { body: toStream(res), contentType: opts.purpose === 'test' ? 'audio/wav' : 'audio/mpeg', chars: text.length }
    },
  }
}
