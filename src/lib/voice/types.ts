/**
 * VOICE-1 PHASE 1 — THE PROVIDER-AGNOSTIC SPEECH LAYER: the contracts every adapter meets.
 *
 * Nothing in Aria talks to Deepgram / Azure / ElevenLabs directly — it asks this layer for "the
 * speech-to-text that is configured" and "the text-to-speech that speaks this language", and gets
 * an object that meets these interfaces, or `null`. `null` means NO server provider is connected
 * and the caller keeps today's behaviour: the browser's own speech (Web Speech API in VoiceInput,
 * window.speechSynthesis in headTTSBridge). That is the inert state, and it is the default.
 *
 * Keys are read server-side only. A browser never sees a key; when it needs to stream directly to a
 * provider it is given a SHORT-LIVED token minted by an owner-authenticated route (see
 * `StreamGrant`).
 */

export type SpeechProviderId = 'deepgram' | 'azure' | 'elevenlabs'

/** The languages Aria offers for dictation. `en-AU` is the default; the rest are staff languages. */
export type VoiceLanguage = 'en-AU' | 'hi' | 'pa' | 'zh' | 'vi' | 'ar' | 'ko'

export interface TranscribeOptions {
  language: VoiceLanguage
  /** The audio's MIME type as recorded, e.g. `audio/webm;codecs=opus`, `audio/wav`, `audio/mpeg`. */
  mimeType: string
}

export interface TranscribeResult {
  text: string
  /** Seconds of audio the provider billed, when it reports it. Unknown → null, never a guess. */
  durationSec: number | null
}

/**
 * What a browser needs to open a provider's streaming socket itself, without ever holding a key.
 * `expiresInSec` is the provider's own figure.
 */
export interface StreamGrant {
  provider: SpeechProviderId
  token: string
  expiresInSec: number
  /** The socket URL, already carrying the model/language query. */
  url: string
  /**
   * How the token rides on the socket. `subprotocol` → `new WebSocket(url, [scheme, token])`;
   * `query` → the token is appended as a query param named `param`.
   */
  auth: { kind: 'subprotocol'; scheme: string } | { kind: 'query'; param: string }
  /** Anything the docs did not let us confirm, said plainly. Empty when fully verified. */
  unverified: string[]
}

export interface SpeechToText {
  readonly id: SpeechProviderId
  supports(language: VoiceLanguage): boolean
  /** Batch: one finished recording in, one transcript out. */
  transcribe(audio: Uint8Array, opts: TranscribeOptions): Promise<TranscribeResult>
  /** Streaming: a short-lived grant for the browser to stream to the provider directly. */
  streamGrant(language: VoiceLanguage): Promise<StreamGrant>
}

export interface SynthesizeOptions {
  language: VoiceLanguage
  /** Provider voice id. Omitted → the adapter's default for the language. */
  voice?: string | null
  /** 0.7–1.5, clamped by the adapter to what the provider accepts. */
  speed?: number | null
  /** `test` asks for 16 kHz WAV so any provider's STT can read it back in the round-trip test. */
  purpose?: 'speech' | 'test'
}

export interface SynthesizeResult {
  /** Audio bytes, streamed as they arrive from the provider. */
  body: ReadableStream<Uint8Array>
  contentType: string
  /** Characters billed (the provider bills per character). */
  chars: number
}

export interface VoiceOption {
  id: string
  label: string
  language: VoiceLanguage
}

export interface TextToSpeech {
  readonly id: SpeechProviderId
  supports(language: VoiceLanguage): boolean
  /** Voices for a language — the adapter's verified defaults, or the provider's live list. */
  voices(language: VoiceLanguage): Promise<VoiceOption[]>
  synthesize(text: string, opts: SynthesizeOptions): Promise<SynthesizeResult>
}

/** A provider error that is safe to show: it never carries a key, a header or a raw body. */
export class VoiceProviderError extends Error {
  constructor(
    readonly provider: SpeechProviderId | 'plivo',
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'VoiceProviderError'
  }
}

/** The environment as this layer reads it — injectable so tests never touch process.env. */
export type VoiceEnv = Record<string, string | undefined>

/** The fetch this layer uses — injectable so tests mock the provider, never the network. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>
