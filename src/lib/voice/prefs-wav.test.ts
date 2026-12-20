import { describe, it, expect } from 'vitest'
import { readVoicePrefs, writeVoicePrefs, normalisePrefs, DEFAULT_VOICE_PREFS } from './prefs'
import { encodeWav, downsample, silenceGate, rms } from './wav'
import { speakableText, SPEAK_MAX_CHARS } from './speakable'

function mem() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } } }

describe('VOICE-1 per-device voice prefs', () => {
  it('defaults are today’s behaviour: en-AU, provider default voice, normal speed', () => {
    expect(readVoicePrefs(mem())).toEqual(DEFAULT_VOICE_PREFS)
    expect(DEFAULT_VOICE_PREFS).toEqual({ language: 'en-AU', voice: null, speed: 1 })
  })
  it('round-trips and clamps', () => {
    const s = mem()
    writeVoicePrefs({ language: 'pa', speed: 9 }, s)
    expect(readVoicePrefs(s)).toEqual({ language: 'pa', voice: null, speed: 1.5 })
  })
  it('junk never breaks the page', () => {
    expect(normalisePrefs({ language: 'klingon', speed: 'fast', voice: 5 })).toEqual(DEFAULT_VOICE_PREFS)
    const broken = { getItem: () => '{not json', setItem: () => { throw new Error('quota') } }
    expect(readVoicePrefs(broken)).toEqual(DEFAULT_VOICE_PREFS)
    expect(() => writeVoicePrefs({ speed: 1.2 }, broken)).not.toThrow()
  })
})

describe('VOICE-1 WAV recording helpers', () => {
  it('writes a valid 16 kHz mono 16-bit RIFF header', () => {
    const w = encodeWav(new Float32Array([0, 1, -1, 0.5]), 16000)
    const v = new DataView(w.buffer)
    expect(String.fromCharCode(...w.slice(0, 4))).toBe('RIFF')
    expect(String.fromCharCode(...w.slice(8, 12))).toBe('WAVE')
    expect(v.getUint16(22, true)).toBe(1)        // mono
    expect(v.getUint32(24, true)).toBe(16000)    // rate
    expect(v.getUint16(34, true)).toBe(16)       // bits
    expect(v.getUint32(40, true)).toBe(8)        // 4 samples × 2 bytes
    expect(v.getInt16(46, true)).toBe(0x7fff)
    expect(v.getInt16(48, true)).toBe(-0x8000)
  })
  it('downsamples 48 kHz → 16 kHz to a third of the length', () => {
    expect(downsample(new Float32Array(4800), 48000).length).toBe(1600)
  })
  it('silence gate: ends after a pause that follows speech, or after a long silent lead', () => {
    const g = silenceGate({ threshold: 0.1, silenceMs: 1000, maxLeadMs: 3000 })
    expect(g.push(0.5, 100)).toBe(false)
    expect(g.push(0.0, 600)).toBe(false)
    expect(g.push(0.0, 500)).toBe(true)
    const lead = silenceGate({ threshold: 0.1, silenceMs: 1000, maxLeadMs: 3000 })
    expect(lead.push(0, 2000)).toBe(false)
    expect(lead.push(0, 1000)).toBe(true)
    expect(lead.heard).toBe(false)
    expect(rms(new Float32Array([1, -1]))).toBe(1)
  })
})

describe('VOICE-1 speakable text', () => {
  it('strips markdown with the bridge’s own cleaner and caps at a sentence boundary', () => {
    expect(speakableText('**Hi** [mood:happy] there')).toBe('Hi there')
    const long = ('This is one sentence. ').repeat(200)
    const out = speakableText(long)
    expect(out.length).toBeLessThanOrEqual(SPEAK_MAX_CHARS)
    expect(out.endsWith('.')).toBe(true)
  })
})
