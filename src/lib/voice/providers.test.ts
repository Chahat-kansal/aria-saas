import { describe, it, expect, vi } from 'vitest'
import { deepgramStt, deepgramTts, DEEPGRAM_TTS_MAX_CHARS } from './providers/deepgram'
import { azureStt, azureTts, azureContentType } from './providers/azure'
import { elevenLabsStt, elevenLabsTts, elevenModelFor, ELEVENLABS_DEFAULT_VOICE } from './providers/elevenlabs'
import { clampSpeed, safeProviderMessage } from './providers/shared'
import type { FetchLike } from './types'

type Call = { url: string; init?: RequestInit }
function mockFetch(responder: (url: string, init?: RequestInit) => Response) {
  const calls: Call[] = []
  const f: FetchLike = vi.fn(async (url: string, init?: RequestInit) => { calls.push({ url, init }); return responder(url, init) })
  return { f, calls }
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } })
const header = (c: Call, k: string) => (c.init?.headers as Record<string, string> | undefined)?.[k]
const audio = new Uint8Array([1, 2, 3])

describe('Deepgram adapter (request shapes from the 20 Dec 2026 API reference)', () => {
  it('STT posts raw audio to /v1/listen with model=nova-3, the language, and a Token header', async () => {
    const { f, calls } = mockFetch(() => json({ metadata: { duration: 2.5 }, results: { channels: [{ alternatives: [{ transcript: ' flat white ' }] }] } }))
    const r = await deepgramStt('dg-key', f).transcribe(audio, { language: 'en-AU', mimeType: 'audio/wav' })
    expect(r).toEqual({ text: 'flat white', durationSec: 2.5 })
    const u = new URL(calls[0].url)
    expect(u.origin + u.pathname).toBe('https://api.deepgram.com/v1/listen')
    expect(u.searchParams.get('model')).toBe('nova-3')
    expect(u.searchParams.get('language')).toBe('en-AU')
    expect(header(calls[0], 'Authorization')).toBe('Token dg-key')
    expect(header(calls[0], 'Content-Type')).toBe('audio/wav')
  })

  it('TTS uses an Australian Aura-2 voice by default, clips at 2,000 chars, sends speed', async () => {
    const { f, calls } = mockFetch(() => new Response(new Uint8Array([9, 9]), { status: 200 }))
    const r = await deepgramTts('dg-key', f).synthesize('x'.repeat(2500), { language: 'en-AU', speed: 1.2 })
    const u = new URL(calls[0].url)
    expect(u.pathname).toBe('/v1/speak')
    expect(u.searchParams.get('model')).toBe('aura-2-theia-en')
    expect(u.searchParams.get('speed')).toBe('1.2')
    expect(JSON.parse(String(calls[0].init?.body)).text.length).toBe(DEEPGRAM_TTS_MAX_CHARS)
    expect(r.chars).toBe(DEEPGRAM_TTS_MAX_CHARS)
    expect(r.contentType).toBe('audio/mpeg')
  })

  it('TTS test purpose asks for 16 kHz WAV', async () => {
    const { f, calls } = mockFetch(() => new Response(new Uint8Array([1]), { status: 200 }))
    const r = await deepgramTts('k', f).synthesize('hi', { language: 'en-AU', purpose: 'test' })
    const u = new URL(calls[0].url)
    expect([u.searchParams.get('encoding'), u.searchParams.get('container'), u.searchParams.get('sample_rate')]).toEqual(['linear16', 'wav', '16000'])
    expect(r.contentType).toBe('audio/wav')
  })

  it('a stream grant is a short-lived token from /v1/auth/grant, never the key', async () => {
    const { f, calls } = mockFetch(() => json({ access_token: 'jwt-abc', expires_in: 60 }))
    const g = await deepgramStt('dg-key', f).streamGrant('hi')
    expect(calls[0].url).toBe('https://api.deepgram.com/v1/auth/grant')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ ttl_seconds: 60 })
    expect(g.token).toBe('jwt-abc')
    expect(JSON.stringify(g)).not.toContain('dg-key')
    expect(g.url).toMatch(/^wss:\/\/api\.deepgram\.com\/v1\/listen\?/)
    expect(g.unverified.length).toBeGreaterThan(0)
  })

  it('a provider error carries the status and message, never the key', async () => {
    const { f } = mockFetch(() => json({ err_msg: 'Invalid credentials.' }, 401))
    await expect(deepgramStt('dg-SECRET', f).transcribe(audio, { language: 'en-AU', mimeType: 'audio/wav' }))
      .rejects.toThrow(/HTTP 401: Invalid credentials/)
    await deepgramStt('dg-SECRET', f).transcribe(audio, { language: 'en-AU', mimeType: 'audio/wav' }).catch(e => {
      expect(String(e.message)).not.toContain('dg-SECRET')
    })
  })
})

describe('Azure adapter', () => {
  it('only WAV or OGG/Opus reach Azure — anything else is refused before a network call', async () => {
    expect(azureContentType('audio/wav')).toBe('audio/wav; codecs=audio/pcm; samplerate=16000')
    expect(azureContentType('audio/ogg;codecs=opus')).toBe('audio/ogg; codecs=opus')
    expect(azureContentType('audio/webm')).toBeNull()
    const { f, calls } = mockFetch(() => json({}))
    await expect(azureStt({ key: 'k', region: 'australiaeast' }, f).transcribe(audio, { language: 'en-AU', mimeType: 'audio/webm' })).rejects.toThrow(/WAV or OGG/)
    expect(calls.length).toBe(0)
  })

  it('STT hits the australiaeast host with the BCP-47 locale and reads DisplayText; Duration ticks → seconds', async () => {
    const { f, calls } = mockFetch(() => json({ RecognitionStatus: 'Success', DisplayText: 'Two lattes.', Duration: 25_000_000 }))
    const r = await azureStt({ key: 'az', region: 'australiaeast' }, f).transcribe(audio, { language: 'pa', mimeType: 'audio/wav' })
    expect(r).toEqual({ text: 'Two lattes.', durationSec: 2.5 })
    expect(calls[0].url).toMatch(/^https:\/\/australiaeast\.stt\.speech\.microsoft\.com\/speech\/recognition\/conversation\/cognitiveservices\/v1\?language=pa-IN/)
    expect(header(calls[0], 'Ocp-Apim-Subscription-Key')).toBe('az')
  })

  it('a custom endpoint uses the verified resource-domain paths', async () => {
    const { f, calls } = mockFetch(() => json({ RecognitionStatus: 'NoMatch' }))
    const r = await azureStt({ key: 'az', region: 'australiaeast', endpoint: 'https://sip.cognitiveservices.azure.com/' }, f).transcribe(audio, { language: 'en-AU', mimeType: 'audio/wav' })
    expect(r.text).toBe('')   // NoMatch is "heard nothing", not an error
    expect(calls[0].url).toMatch(/^https:\/\/sip\.cognitiveservices\.azure\.com\/stt\/speech\/recognition/)
  })

  it('TTS picks a voice from the LIVE list for the locale, never an invented name; SSML is escaped', async () => {
    const { f, calls } = mockFetch(url => url.endsWith('/voices/list')
      ? json([{ ShortName: 'en-US-X', Locale: 'en-US' }, { ShortName: 'en-AU-Live1Neural', Locale: 'en-AU', VoiceType: 'Neural', Gender: 'Female' }])
      : new Response(new Uint8Array([1]), { status: 200 }))
    const tts = azureTts({ key: 'az', region: 'australiaeast' }, f)
    await tts.synthesize('Fish & chips <today>', { language: 'en-AU', speed: 1.1 })
    const body = String(calls[1].init?.body)
    expect(body).toContain("name='en-AU-Live1Neural'")
    expect(body).toContain('Fish &amp; chips &lt;today&gt;')
    expect(body).toContain("rate='+10%'")
    expect(header(calls[1], 'X-Microsoft-OutputFormat')).toBe('audio-24khz-48kbitrate-mono-mp3')
  })

  it('no voice listed for the locale → an honest error, not a guessed voice', async () => {
    const { f } = mockFetch(() => json([{ ShortName: 'en-AU-ANeural', Locale: 'en-AU' }]))
    await expect(azureTts({ key: 'az', region: 'australiaeast' }, f).synthesize('नमस्ते', { language: 'hi' })).rejects.toThrow(/no neural voice listed for hi-IN/)
  })
})

describe('ElevenLabs adapter', () => {
  it('English uses Flash with no language code; Punjabi uses Eleven v3 with language_code=pa', () => {
    expect(elevenModelFor('en-AU')).toEqual({ model_id: 'eleven_flash_v2_5', language_code: null })
    expect(elevenModelFor('pa')).toEqual({ model_id: 'eleven_v3', language_code: 'pa' })
  })

  it('TTS streams from /text-to-speech/{voice}/stream with the xi-api-key header and the repo default voice', async () => {
    const { f, calls } = mockFetch(() => new Response(new Uint8Array([1]), { status: 200 }))
    await elevenLabsTts('el', f).synthesize('ਸਤ ਸ੍ਰੀ ਅਕਾਲ', { language: 'pa' })
    expect(calls[0].url).toBe('https://api.elevenlabs.io/v1/text-to-speech/' + ELEVENLABS_DEFAULT_VOICE + '/stream?output_format=mp3_44100_128')
    expect(header(calls[0], 'xi-api-key')).toBe('el')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ text: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ', model_id: 'eleven_v3', language_code: 'pa' })
  })

  it('STT posts multipart with model_id=scribe_v3 and reads text', async () => {
    const { f, calls } = mockFetch(() => json({ text: 'hello', words: [{ end: 1.4 }] }))
    const r = await elevenLabsStt('el', f).transcribe(audio, { language: 'en-AU', mimeType: 'audio/wav' })
    expect(r).toEqual({ text: 'hello', durationSec: 1.4 })
    const fd = calls[0].init?.body as FormData
    expect(fd.get('model_id')).toBe('scribe_v3')
    expect(fd.get('language_code')).toBe('en')
    expect(fd.get('file')).toBeInstanceOf(Blob)
  })

  it('stream grant is the single-use realtime_scribe token', async () => {
    const { f, calls } = mockFetch(() => json({ token: 'sutkn_1' }))
    const g = await elevenLabsStt('el', f).streamGrant('en-AU')
    expect(calls[0].url).toBe('https://api.elevenlabs.io/v1/single-use-token/realtime_scribe')
    expect(g.token).toBe('sutkn_1')
  })
})

describe('shared helpers', () => {
  it('speed is clamped to 0.7–1.5; junk → 1', () => {
    expect(clampSpeed(3)).toBe(1.5); expect(clampSpeed(0.2)).toBe(0.7); expect(clampSpeed(undefined)).toBe(1); expect(clampSpeed(NaN)).toBe(1)
  })
  it('provider messages are capped at 160 chars', async () => {
    const m = await safeProviderMessage(new Response('x'.repeat(500), { status: 500 }), 'Boom')
    expect(m.length).toBeLessThan(200)
  })
})
