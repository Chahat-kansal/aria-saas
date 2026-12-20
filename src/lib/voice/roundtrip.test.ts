import { describe, it, expect, vi } from 'vitest'
import { runRoundTrip, heardTheSentence, TEST_SENTENCE } from './roundtrip'
import type { FetchLike } from './types'

// VOICE-1 PHASE 5 — the Test button reports what really happened, both halves.
// MUTATION CHECK (run, see RUN-VOICE-1.md): make `passed` ignore heardTheSentence → "garbled" goes red.

const log = vi.fn(async () => {})
const dgOk: FetchLike = async (url: string) => url.includes('/speak')
  ? new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 })
  : new Response(JSON.stringify({ metadata: { duration: 2 }, results: { channels: [{ alternatives: [{ transcript: 'Hello from Aria. Your voice is connected.' }] }] } }), { status: 200 })

describe('voice round trip', () => {
  it('nothing connected → says so, calls nothing', async () => {
    const f = vi.fn()
    const r = await runRoundTrip({}, log, 'b1', f)
    expect(r.passed).toBe(false)
    expect(r.tts.error).toMatch(/No text-to-speech/)
    expect(f).not.toHaveBeenCalled()
  })
  it('Deepgram: speaks WAV, hears it back, passes, logs both halves', async () => {
    log.mockClear()
    const r = await runRoundTrip({ DEEPGRAM_API_KEY: 'k' }, log, 'b1', dgOk)
    expect(r.tts).toMatchObject({ ok: true, provider: 'deepgram', bytes: 4, contentType: 'audio/wav' })
    expect(r.stt).toMatchObject({ ok: true, provider: 'deepgram', heard: TEST_SENTENCE })
    expect(r.passed).toBe(true)
    expect(log).toHaveBeenCalledTimes(2)
  })
  it('garbled transcript → not passed, even though both calls succeeded', async () => {
    const f: FetchLike = async (url: string) => url.includes('/speak')
      ? new Response(new Uint8Array([1]), { status: 200 })
      : new Response(JSON.stringify({ results: { channels: [{ alternatives: [{ transcript: 'banana' }] }] } }), { status: 200 })
    const r = await runRoundTrip({ DEEPGRAM_API_KEY: 'k' }, log, 'b1', f)
    expect(r.tts.ok && r.stt.ok).toBe(true)
    expect(r.passed).toBe(false)
  })
  it('a bad key surfaces the provider’s error, not a crash', async () => {
    const f: FetchLike = async () => new Response(JSON.stringify({ err_msg: 'Invalid credentials.' }), { status: 401 })
    const r = await runRoundTrip({ DEEPGRAM_API_KEY: 'bad' }, log, 'b1', f)
    expect(r.tts.ok).toBe(false)
    expect(r.tts.error).toMatch(/401/)
    expect(r.stt.skipped).toMatch(/working speech/)
  })
  it('ElevenLabs alone: MP3 speech is read back by Scribe (which takes MP3)', async () => {
    const f: FetchLike = async (url: string) => url.includes('/text-to-speech/')
      ? new Response(new Uint8Array([1, 2]), { status: 200 })
      : new Response(JSON.stringify({ text: 'Hello from Aria, your voice is connected' }), { status: 200 })
    const r = await runRoundTrip({ ELEVENLABS_API_KEY: 'e' }, log, 'b1', f)
    expect(r.tts).toMatchObject({ ok: true, provider: 'elevenlabs', contentType: 'audio/mpeg' })
    expect(r.stt).toMatchObject({ ok: true, provider: 'elevenlabs' })
    expect(r.passed).toBe(true)
  })
  it('heardTheSentence tolerates punctuation and small misses', () => {
    expect(heardTheSentence('hello from aria your voice is connected')).toBe(true)
    expect(heardTheSentence('hello')).toBe(false)
  })
})
