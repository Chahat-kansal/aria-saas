import type { FetchLike, SpeechProviderId, VoiceEnv } from './types'
import { VoiceProviderError } from './types'
import { selectStt, selectTts } from './select'
import { sttCostMicros, ttsCostMicros } from './pricing'
import { voiceModelFor, type VoiceCallLog } from './log'

/**
 * VOICE-1 PHASE 5 — THE "TEST" BUTTON: a ~2-second round trip through the CONNECTED providers.
 * Aria speaks a fixed sentence (TTS, 16 kHz WAV where the provider offers it), then the configured
 * STT transcribes that audio. Both halves report what really happened — provider, milliseconds,
 * bytes, and what was heard — so "connected" on the card means "worked just now", not "a key is set".
 */

export const TEST_SENTENCE = 'Hello from Aria. Your voice is connected.'

export interface RoundTrip {
  tts: { ok: boolean; provider: SpeechProviderId | null; ms: number; bytes: number; contentType: string | null; error: string | null }
  stt: { ok: boolean; provider: SpeechProviderId | null; ms: number; heard: string | null; error: string | null; skipped: string | null }
  /** True only when both halves worked and the words came back. */
  passed: boolean
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader()
  const parts: Uint8Array[] = []
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) { parts.push(value); n += value.length }
  }
  const out = new Uint8Array(n)
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

const words = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(w => w.length > 2)

/** True when most of the test sentence's words came back. */
export function heardTheSentence(heard: string): boolean {
  const want = words(TEST_SENTENCE)
  const got = new Set(words(heard))
  return want.filter(w => got.has(w)).length >= Math.ceil(want.length * 0.6)
}

export async function runRoundTrip(env: VoiceEnv, log: (l: VoiceCallLog) => Promise<void>, businessId: string, fetchImpl?: FetchLike): Promise<RoundTrip> {
  const res: RoundTrip = {
    tts: { ok: false, provider: null, ms: 0, bytes: 0, contentType: null, error: null },
    stt: { ok: false, provider: null, ms: 0, heard: null, error: null, skipped: null },
    passed: false,
  }
  const tts = selectTts(env, 'en-AU', fetchImpl)
  const stt = selectStt(env, 'en-AU', fetchImpl)
  if (!tts) { res.tts.error = 'No text-to-speech provider is connected'; res.stt.skipped = 'Needs speech to test with'; return res }
  res.tts.provider = tts.id
  let audio: Uint8Array | null = null
  const t0 = Date.now()
  try {
    const out = await tts.synthesize(TEST_SENTENCE, { language: 'en-AU', purpose: 'test' })
    audio = await readAll(out.body)
    res.tts = { ...res.tts, ok: audio.length > 0, ms: Date.now() - t0, bytes: audio.length, contentType: out.contentType, error: audio.length > 0 ? null : 'The provider returned no audio' }
    await log({ businessId, provider: tts.id, kind: 'test', model: voiceModelFor(tts.id, 'tts'), latencyMs: res.tts.ms, success: res.tts.ok, costMicros: ttsCostMicros(tts.id, out.chars), summary: 'voice test tts' })
  } catch (e) {
    res.tts = { ...res.tts, ms: Date.now() - t0, error: e instanceof VoiceProviderError ? e.message : 'Text-to-speech failed' }
    await log({ businessId, provider: tts.id, kind: 'test', model: voiceModelFor(tts.id, 'tts'), latencyMs: res.tts.ms, success: false, costMicros: null, error: res.tts.error })
  }
  if (!stt) { res.stt.skipped = 'No speech-to-text provider is connected'; return res }
  res.stt.provider = stt.id
  if (!audio || !res.tts.ok) { res.stt.skipped = 'Needs working speech to test with'; return res }
  // Azure's short-audio STT reads only WAV / OGG. ElevenLabs speaks MP3 here, so that pairing cannot
  // be round-tripped — say so rather than report a false failure.
  if (stt.id === 'azure' && res.tts.contentType !== 'audio/wav') {
    res.stt.skipped = 'Azure dictation reads WAV only; ' + tts.id + ' speaks MP3, so this pair is tested one half at a time'
    return res
  }
  const t1 = Date.now()
  try {
    const r = await stt.transcribe(audio, { language: 'en-AU', mimeType: res.tts.contentType ?? 'audio/wav' })
    res.stt = { ...res.stt, ok: true, ms: Date.now() - t1, heard: r.text }
    await log({ businessId, provider: stt.id, kind: 'test', model: voiceModelFor(stt.id, 'stt'), latencyMs: res.stt.ms, success: true, costMicros: sttCostMicros(stt.id, r.durationSec), summary: 'voice test stt' })
  } catch (e) {
    res.stt = { ...res.stt, ms: Date.now() - t1, error: e instanceof VoiceProviderError ? e.message : 'Speech-to-text failed' }
    await log({ businessId, provider: stt.id, kind: 'test', model: voiceModelFor(stt.id, 'stt'), latencyMs: res.stt.ms, success: false, costMicros: null, error: res.stt.error })
  }
  res.passed = res.tts.ok && res.stt.ok && heardTheSentence(res.stt.heard ?? '')
  return res
}
