import { describe, it, expect } from 'vitest'
import { sttCostMicros, ttsCostMicros, monthlySpeechEstimate, monthlyPlivoEstimate } from './pricing'
import { voiceLogRow } from './log'
import { voiceStatus } from './status'

describe('VOICE-1 pricing (RULE 11) — list-price estimates, dated', () => {
  it('Deepgram: 60 s of batch STT = $0.0043; 1,000 chars of Aura-2 = $0.03', () => {
    expect(sttCostMicros('deepgram', 60)).toBe(4300)
    expect(ttsCostMicros('deepgram', 1000)).toBe(30000)
  })
  it('unknown duration → null cost, never $0 (GROUNDING-TEETH)', () => {
    expect(sttCostMicros('azure', null)).toBeNull()
  })
  it('ElevenLabs multilingual (v3) costs double Flash', () => {
    expect(ttsCostMicros('elevenlabs', 1000, true)).toBe(2 * ttsCostMicros('elevenlabs', 1000, false))
  })
  it('monthly café estimates match the research notes arithmetic', () => {
    expect(monthlySpeechEstimate('deepgram')).toMatchObject({ sttUsd: 2.58, ttsUsd: 8.1, totalUsd: 10.68 })
    expect(monthlySpeechEstimate('azure')).toMatchObject({ sttUsd: 10, ttsUsd: 4.05 })
    expect(monthlyPlivoEstimate().totalUsd).toBe(5.85)
  })
})

describe('ledger row fits the live aria_ai_calls CHECKs (read 20 Dec 2026)', () => {
  it('provider=other, role=other, cost_tag matches the regex, vendor in model_provider', () => {
    const r = voiceLogRow({ businessId: null, provider: 'deepgram', kind: 'stt', model: 'nova-3', latencyMs: 12.4, success: true, costMicros: 4300 })
    expect(r.provider).toBe('other'); expect(r.role).toBe('other'); expect(r.model_provider).toBe('deepgram')
    expect(String(r.cost_tag)).toMatch(/^[a-z0-9][a-z0-9_:.-]{0,63}$/)
    expect(r.latency_ms).toBe(12)
  })
})

describe('status reports presence, never a secret value', () => {
  it('no value, prefix or length of any key appears in the status JSON', () => {
    const env = { DEEPGRAM_API_KEY: 'SECRET_DG_123', AZURE_SPEECH_KEY: 'SECRET_AZ', AZURE_SPEECH_REGION: 'australiaeast', PLIVO_AUTH_ID: 'SECRET_ID', PLIVO_AUTH_TOKEN: 'SECRET_TOK' }
    const s = JSON.stringify(voiceStatus(env))
    expect(s).not.toMatch(/SECRET/)
    const st = voiceStatus(env)
    expect(st.serverVoice).toBe(true)
    expect(st.providers.find(p => p.id === 'deepgram')?.connected).toBe(true)
    expect(st.providers.find(p => p.id === 'elevenlabs')?.connected).toBe(false)
    expect(st.telephony.connected).toBe(true)
    expect(st.telephony.recording.allowed).toBe(false)
  })
  it('inert: nothing configured → serverVoice false', () => {
    expect(voiceStatus({}).serverVoice).toBe(false)
  })
})
