import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchServerSpeech, markServerVoiceUp, serverSttFor, serverTtsFor, serverVoiceDown, transcribeOnServer } from './client'
import type { VoiceStatus } from './status'

const status = { serverVoice: true, languages: [{ language: 'en-AU', label: '', stt: 'elevenlabs', tts: 'elevenlabs' }] } as unknown as VoiceStatus
const answer = (r: () => Response | Promise<Response>) => vi.stubGlobal('fetch', vi.fn(async () => r()))
beforeEach(() => { vi.stubGlobal('window', { SpeechRecognition: class {} }); markServerVoiceUp('stt'); markServerVoiceUp('tts') })
afterEach(() => vi.unstubAllGlobals())

describe('server voice failure', () => {
  it('a failed take stops the server being asked again; the browser recogniser takes over', async () => {
    answer(() => new Response('{}', { status: 502 }))
    expect(serverSttFor(status, 'en-AU')).toBe(true)
    expect((await transcribeOnServer(new Blob(['a']), 'en-AU')).ok).toBe(false)
    expect(serverSttFor(status, 'en-AU')).toBe(false)
    expect(serverVoiceDown('stt', Date.now() + 61 * 60_000)).toBe(false)
  })
  it('a browser with no recogniser keeps trying the server — it has nothing else', async () => {
    answer(() => new Response('{}', { status: 502 }))
    await transcribeOnServer(new Blob(['a']), 'en-AU')
    vi.stubGlobal('window', {})
    expect(serverSttFor(status, 'en-AU')).toBe(true)
  })
  it('speech that fails, or comes back empty, returns null so the device voice reads it', async () => {
    answer(() => new Response('', { status: 200 }))
    expect(await fetchServerSpeech('hello', 'en-AU')).toBeNull()
    expect(serverTtsFor(status, 'en-AU')).toBe(false)
  })
  it('being asked too fast is not the provider being down', async () => {
    answer(() => new Response('{}', { status: 429 }))
    await fetchServerSpeech('hello', 'en-AU'); await transcribeOnServer(new Blob(['a']), 'en-AU')
    expect(serverVoiceDown('tts')).toBe(false); expect(serverVoiceDown('stt')).toBe(false)
  })
})
