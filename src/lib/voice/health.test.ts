import { beforeEach, describe, expect, it } from 'vitest'
import { resetVoiceHealth, voiceHealth, workingVoiceEnv } from './health'
import { voiceStatus } from './status'

// GAPS-1 (B5) — a key that is set but refused must not win routing, or the first dictation is lost.
const env = { ELEVENLABS_API_KEY: 'x' }
const answering = (status: number, body = '') => (async () => new Response(body, { status })) as unknown as typeof fetch
beforeEach(resetVoiceHealth)

describe('voice health', () => {
  it('a refused key takes the provider out, so the page uses the browser from the first tap', async () => {
    const h = await voiceHealth(env, answering(401, '{"detail":{"status":"invalid_api_key"}}'))
    expect(h.elevenlabs).toBe('refused')
    const s = voiceStatus(env, h)
    expect(s.serverVoice).toBe(false)
    expect(s.languages.every(l => l.stt === null && l.tts === null)).toBe(true)
    expect(s.providers.find(p => p.id === 'elevenlabs')).toMatchObject({ connected: false, refused: true })
  })
  it('a speech-only key, an outage and a timeout do not switch a voice off', async () => {
    expect((await voiceHealth(env, answering(401, '{"detail":{"status":"missing_permissions"}}'))).elevenlabs).toBe('unknown')
    resetVoiceHealth()
    expect((await voiceHealth(env, answering(500))).elevenlabs).toBe('unknown')
    resetVoiceHealth()
    const h = await voiceHealth(env, (async () => { throw new Error('timeout') }) as never)
    expect(h.elevenlabs).toBe('unknown')
    expect(voiceStatus(env, h).serverVoice).toBe(true)
  })
  it('falls to the next working provider', async () => {
    const both = { ELEVENLABS_API_KEY: 'x', DEEPGRAM_API_KEY: 'y' }
    const h = await voiceHealth(both, (async (u: string) => new Response('', { status: u.includes('deepgram') ? 401 : 200 })) as never)
    expect(voiceStatus(both, h).order).toEqual(['elevenlabs'])
    expect(workingVoiceEnv(both, h).DEEPGRAM_API_KEY).toBeUndefined()
  })
  it('asks once per ten minutes', async () => {
    let n = 0
    const f = (async () => { n++; return new Response('', { status: 200 }) }) as never
    await voiceHealth(env, f, 1000); await voiceHealth(env, f, 2000); await voiceHealth(env, f, 1000 + 11 * 60_000)
    expect(n).toBe(2)
  })
})
