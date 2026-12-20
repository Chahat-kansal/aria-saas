import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// VOICE-1 — the speech routes are INERT without keys (404 no_provider → the client keeps browser
// speech), log every provider call to aria_ai_calls, and never return a key.
// MUTATION CHECK (run, see RUN-VOICE-1.md): make selectTts ignore env and always return Deepgram →
// "inert without keys" goes red.

const inserts: Array<{ table: string; row: Record<string, unknown> }> = []
const fakeAdmin = {
  from: (table: string) => ({
    insert: async (row: Record<string, unknown>) => { inserts.push({ table, row }); return { error: null } },
  }),
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeAdmin }))
vi.mock('@/lib/rate-limit', () => ({ limit: async () => ({ ok: true, remaining: 9, reset: 0, retryAfter: 0 }) }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withErrorCapture: (_n: string, fn: unknown) => fn,
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: {}, userId: 'u1', businessId: 'b1' }),
}))

const KEYS = ['DEEPGRAM_API_KEY', 'AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION', 'ELEVENLABS_API_KEY', 'VOICE_PROVIDER']
const saved: Record<string, string | undefined> = {}
beforeEach(() => { inserts.length = 0; for (const k of KEYS) { saved[k] = process.env[k]; delete process.env[k] } })
afterEach(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] } vi.unstubAllGlobals() })

type H = (r: Request) => Promise<Response>
const ttsReq = (body: unknown) => new Request('http://aria.test/api/voice/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const sttReq = (lang = 'en-AU') => {
  const fd = new FormData()
  fd.append('audio', new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/wav' }), 'a.wav')
  fd.append('language', lang)
  return new Request('http://aria.test/api/voice/stt', { method: 'POST', body: fd })
}

describe('VOICE-1 speech routes', () => {
  it('inert without keys: tts, stt and token answer 404 no_provider and call no provider', async () => {
    const fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy)
    const tts = (await import('./tts/route')).POST as unknown as H
    const stt = (await import('./stt/route')).POST as unknown as H
    const tok = (await import('./token/route')).POST as unknown as H
    for (const res of [await tts(ttsReq({ text: 'Hello' })), await stt(sttReq()), await tok(ttsReq({}))]) {
      expect(res.status).toBe(404)
      expect(await res.json()).toMatchObject({ error: 'no_provider', fallback: 'browser' })
    }
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(inserts.length).toBe(0)
  })

  it('with Deepgram connected, tts streams audio and writes one priced ledger row', async () => {
    process.env.DEEPGRAM_API_KEY = 'dg-SECRET'
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([7, 7, 7]), { status: 200 })))
    const tts = (await import('./tts/route')).POST as unknown as H
    const res = await tts(ttsReq({ text: '**Revenue** today is shown on screen.' }))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('audio/mpeg')
    expect(res.headers.get('x-voice-provider')).toBe('deepgram')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([7, 7, 7]))
    expect(inserts).toHaveLength(1)
    expect(inserts[0].table).toBe('aria_ai_calls')
    expect(inserts[0].row).toMatchObject({ provider: 'other', model_provider: 'deepgram', cost_tag: 'voice:tts', business_id: 'b1', success: true })
    expect(Number(inserts[0].row.cost_usd_micros)).toBeGreaterThan(0)
  })

  it('with Deepgram connected, stt returns the transcript and a provider failure is a 502 without the key', async () => {
    process.env.DEEPGRAM_API_KEY = 'dg-SECRET'
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ metadata: { duration: 3 }, results: { channels: [{ alternatives: [{ transcript: 'two flat whites' }] }] } }), { status: 200 })))
    const stt = (await import('./stt/route')).POST as unknown as H
    const ok = await stt(sttReq())
    expect(await ok.json()).toEqual({ text: 'two flat whites', provider: 'deepgram', language: 'en-AU' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ err_msg: 'bad' }), { status: 401 })))
    const bad = await stt(sttReq())
    expect(bad.status).toBe(502)
    expect(JSON.stringify(await bad.json())).not.toContain('dg-SECRET')
  })

  it('tts refuses empty text', async () => {
    process.env.DEEPGRAM_API_KEY = 'k'
    const tts = (await import('./tts/route')).POST as unknown as H
    expect((await tts(ttsReq({ text: '  ' }))).status).toBe(400)
  })
})
