import { describe, it, expect, vi, beforeEach } from 'vitest'

// VOICE-1 PHASE 2 — server read-aloud in the avatar's voice bridge. Inert by default: with no
// configureServerVoice() call, speakAriaText goes to speechSynthesis exactly as before.
// MUTATION CHECK (run, see RUN-VOICE-1.md): delete the `if (_serverVoice) { serverSpeak… }` line →
// 2 tests go red ("configured", "stopped in flight"). Inverting the guard ALSO turns those 2 red but
// leaves "inert" green — by design: serverSpeak() re-checks the config and falls back to
// speechSynthesis when it is null, so the inert path is protected twice.

const speak = vi.fn()
const cancel = vi.fn()
const started: unknown[] = []
class FakeCtx {
  state = 'running'
  currentTime = 0
  destination = {}
  resume = async () => {}
  decodeAudioData = vi.fn(async () => ({ duration: 1.5 }))
  createBufferSource() {
    const src = { buffer: null as unknown, connect: () => {}, start: () => { started.push(src) }, stop: () => {}, addEventListener: () => {} }
    return src
  }
}
;(globalThis as unknown as { window: unknown }).window = { speechSynthesis: { speak, cancel, getVoices: () => [] }, AudioContext: FakeCtx }
;(globalThis as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = class { constructor(public text: string) {} }

const flush = () => new Promise(r => setTimeout(r, 0))

describe('headTTSBridge — server voice', () => {
  beforeEach(() => { speak.mockClear(); cancel.mockClear(); started.length = 0 })

  it('inert: nothing configured → speechSynthesis, unchanged', async () => {
    const b = await import('./headTTSBridge')
    b.configureServerVoice(null)
    b.speakAriaText('Hello from the browser voice.', () => {})
    expect(speak).toHaveBeenCalledTimes(1)
    expect(b.serverVoiceActive()).toBe(false)
  })

  it('configured → the server audio is fetched, decoded and played, with a lip-sync schedule', async () => {
    const b = await import('./headTTSBridge')
    const fetchAudio = vi.fn(async () => new ArrayBuffer(8))
    const onSchedule = vi.fn()
    b.configureServerVoice({ fetchAudio })
    b.speakAriaText('Server voice reads this.', onSchedule)
    await flush(); await flush()
    expect(fetchAudio).toHaveBeenCalledWith('Server voice reads this.')
    expect(started.length).toBe(1)
    expect(speak).not.toHaveBeenCalled()
    expect(onSchedule).toHaveBeenCalled()
    b.configureServerVoice(null)
  })

  it('server returns nothing → falls back to speechSynthesis', async () => {
    const b = await import('./headTTSBridge')
    b.configureServerVoice({ fetchAudio: async () => null })
    b.speakAriaText('Fallback sentence here.', () => {})
    await flush(); await flush()
    expect(speak).toHaveBeenCalledTimes(1)
    expect(started.length).toBe(0)
    b.configureServerVoice(null)
  })

  it('stopped while the audio is in flight (mute) → it never plays', async () => {
    const b = await import('./headTTSBridge')
    let release: (v: ArrayBuffer) => void = () => {}
    b.configureServerVoice({ fetchAudio: () => new Promise<ArrayBuffer>(r => { release = r }) })
    b.speakAriaText('Muted before it arrives.', () => {})
    b.stopAriaSpeech()
    release(new ArrayBuffer(8))
    await flush(); await flush()
    expect(started.length).toBe(0)
    expect(speak).not.toHaveBeenCalled()
    b.configureServerVoice(null)
  })
})
