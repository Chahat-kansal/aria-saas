import { describe, it, expect } from 'vitest'
import { providerOrder, selectStt, selectTts, sttProviderFor, ttsProviderFor, languageRouting } from './select'

const DG = { DEEPGRAM_API_KEY: 'dg-secret' }
const AZ = { AZURE_SPEECH_KEY: 'az-secret', AZURE_SPEECH_REGION: 'australiaeast' }
const EL = { ELEVENLABS_API_KEY: 'el-secret' }

describe('VOICE-1 provider selection by env presence', () => {
  it('nothing configured → null everywhere (the inert default: browser speech, unchanged)', () => {
    expect(providerOrder({}).order).toEqual([])
    expect(selectStt({}, 'en-AU')).toBeNull()
    expect(selectTts({}, 'en-AU')).toBeNull()
    expect(languageRouting({}).every(r => r.stt === null && r.tts === null)).toBe(true)
  })

  it('blank values count as not configured', () => {
    expect(selectStt({ DEEPGRAM_API_KEY: '  ' }, 'en-AU')).toBeNull()
  })

  it('Azure needs BOTH key and region', () => {
    expect(selectStt({ AZURE_SPEECH_KEY: 'k' }, 'en-AU')).toBeNull()
    expect(selectStt(AZ, 'en-AU')?.id).toBe('azure')
  })

  it('default order is Deepgram → Azure → ElevenLabs', () => {
    expect(providerOrder({ ...EL, ...AZ, ...DG }).order).toEqual(['deepgram', 'azure', 'elevenlabs'])
    expect(selectStt({ ...EL, ...AZ }, 'en-AU')?.id).toBe('azure')
  })

  it('VOICE_PROVIDER puts a configured provider first', () => {
    expect(providerOrder({ ...DG, ...AZ, VOICE_PROVIDER: 'azure' }).order).toEqual(['azure', 'deepgram'])
    expect(selectTts({ ...DG, ...AZ, VOICE_PROVIDER: 'Azure' }, 'en-AU')?.id).toBe('azure')
  })

  it('VOICE_PROVIDER naming an unconfigured or unknown provider is ignored and reported', () => {
    const a = providerOrder({ ...DG, VOICE_PROVIDER: 'elevenlabs' })
    expect(a.order).toEqual(['deepgram'])
    expect(a.overrideIgnored).toMatch(/ELEVENLABS_API_KEY/)
    expect(providerOrder({ ...DG, VOICE_PROVIDER: 'whisper' }).overrideIgnored).toMatch(/not a known provider/)
  })

  it('VOICE_PROVIDER=browser switches server speech off even with keys present', () => {
    const o = providerOrder({ ...DG, ...EL, VOICE_PROVIDER: 'browser' })
    expect(o.order).toEqual([]); expect(o.forcedBrowser).toBe(true)
    expect(selectTts({ ...DG, VOICE_PROVIDER: 'browser' }, 'en-AU')).toBeNull()
  })

  it('per language: Deepgram reads English aloud, ElevenLabs covers Punjabi and Arabic read-aloud', () => {
    const env = { ...DG, ...EL }
    expect(ttsProviderFor(env, 'en-AU')).toBe('deepgram')
    expect(ttsProviderFor(env, 'pa')).toBe('elevenlabs')
    expect(ttsProviderFor(env, 'ar')).toBe('elevenlabs')
    expect(sttProviderFor(env, 'pa')).toBe('deepgram')
  })

  it('a language no configured provider supports → null, so the browser handles it', () => {
    expect(ttsProviderFor(DG, 'pa')).toBeNull()
    expect(sttProviderFor(EL, 'hi')).toBeNull()
  })
})
