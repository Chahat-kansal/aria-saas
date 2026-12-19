import { describe, it, expect } from 'vitest'
import { readAvatarMuted, writeAvatarMuted, avatarSpeechText, AVATAR_MUTE_KEY } from './avatar-mute'

function mem() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, m }
}

describe('ASK-PARITY-1 P5 — avatar mute', () => {
  it('persists per device', () => {
    const s = mem()
    expect(readAvatarMuted(s)).toBe(false)
    writeAvatarMuted(true, s)
    expect(s.m.get(AVATAR_MUTE_KEY)).toBe('1')
    expect(readAvatarMuted(s)).toBe(true)
    writeAvatarMuted(false, s)
    expect(readAvatarMuted(s)).toBe(false)
  })

  it('never throws when storage does (private mode, full quota)', () => {
    const bad = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('quota') } }
    expect(readAvatarMuted(bad)).toBe(false)
    expect(() => writeAvatarMuted(true, bad)).not.toThrow()
  })

  it('muted speaks nothing; unmuting does not replay what arrived while muted', () => {
    expect(avatarSpeechText('Takings are up.', true, '')).toBe('')
    expect(avatarSpeechText('Takings are up.', false, 'Takings are up.')).toBe('')
    expect(avatarSpeechText('A new answer.', false, 'Takings are up.')).toBe('A new answer.')
    expect(avatarSpeechText('Hello', false, '')).toBe('Hello')
  })
})
