/**
 * VOICE-1 PHASE 2 — 16 kHz mono 16-bit WAV, recorded in the browser.
 *
 * Why WAV and not MediaRecorder: Chrome's MediaRecorder writes WebM/Opus, Firefox writes OGG, Safari
 * writes MP4 — and Azure's short-audio API accepts only WAV/PCM 16 kHz or OGG/Opus. One format every
 * provider here reads is simpler and more honest than per-browser guesswork. 60 s of this is ~1.9 MB.
 * Pure functions, so they are tested without a microphone.
 */

export const WAV_RATE = 16000

/** Upload cap for /api/voice/stt: 60 s of 16 kHz mono 16-bit WAV is ~1.9 MB; 8 MB leaves room for compressed formats. */
export const STT_MAX_BYTES = 8 * 1024 * 1024

/** Linear-interpolation resample of a mono buffer to `outRate`. */
export function downsample(input: Float32Array, inRate: number, outRate = WAV_RATE): Float32Array {
  if (inRate === outRate) return input
  const ratio = inRate / outRate
  const len = Math.floor(input.length / ratio)
  const out = new Float32Array(len)
  for (let i = 0; i < len; i++) {
    const pos = i * ratio
    const i0 = Math.floor(pos)
    const i1 = Math.min(i0 + 1, input.length - 1)
    const f = pos - i0
    out[i] = input[i0] * (1 - f) + input[i1] * f
  }
  return out
}

export function encodeWav(samples: Float32Array, sampleRate = WAV_RATE): Uint8Array {
  const buf = new ArrayBuffer(44 + samples.length * 2)
  const v = new DataView(buf)
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE')
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return new Uint8Array(buf)
}

export function rms(frame: Float32Array): number {
  let sum = 0
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i]
  return frame.length ? Math.sqrt(sum / frame.length) : 0
}

/**
 * End-of-speech detector: once speech has been heard (level above `threshold`), `silenceMs` of quiet
 * ends the take. Before any speech, `maxLeadMs` of silence ends it as "heard nothing".
 */
export function silenceGate(opts: { threshold?: number; silenceMs?: number; maxLeadMs?: number } = {}) {
  const threshold = opts.threshold ?? 0.02
  const silenceMs = opts.silenceMs ?? 1400
  const maxLeadMs = opts.maxLeadMs ?? 6000
  let heard = false
  let quietFor = 0
  let elapsed = 0
  return {
    /** Feed one frame's level and its duration; returns true when the take should end. */
    push(level: number, ms: number): boolean {
      elapsed += ms
      if (level >= threshold) { heard = true; quietFor = 0; return false }
      quietFor += ms
      return heard ? quietFor >= silenceMs : elapsed >= maxLeadMs
    },
    get heard() { return heard },
  }
}
