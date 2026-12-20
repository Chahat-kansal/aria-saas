import { downsample, encodeWav, rms, silenceGate, WAV_RATE } from './wav'

/**
 * VOICE-1 PHASE 2 — record one spoken take as 16 kHz WAV, in the browser.
 *
 * Uses ScriptProcessorNode: deprecated in favour of AudioWorklet but supported by every browser Aria
 * runs in, and it needs no extra static file. The take ends on stop(), on end-of-speech silence
 * (when `autoStop`), or at `maxMs` (60 s — Azure's short-audio limit). The microphone track is always
 * released when the take ends, so the browser's "mic in use" light goes out.
 */

export interface Take {
  /** Ends the take; resolves to the WAV (null if nothing was heard). */
  stop(): Promise<Blob | null>
  /** Ends the take and throws the audio away. */
  cancel(): void
  /** Resolves when the take ends on its own (silence or max length). */
  ended: Promise<Blob | null>
}

export async function startTake(opts: { autoStop?: boolean; maxMs?: number; onLevel?: (l: number) => void } = {}): Promise<Take> {
  const maxMs = opts.maxMs ?? 60_000
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  const Ctx = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)
  const ctx = new Ctx()
  const src = ctx.createMediaStreamSource(stream)
  const proc = ctx.createScriptProcessor(4096, 1, 1)
  const chunks: Float32Array[] = []
  const gate = silenceGate()
  let done = false
  let resolveEnded: (b: Blob | null) => void = () => {}
  const ended = new Promise<Blob | null>(r => { resolveEnded = r })
  const started = Date.now()

  const finish = (keep: boolean): Blob | null => {
    if (done) return null
    done = true
    try { proc.disconnect(); src.disconnect() } catch { /* already */ }
    stream.getTracks().forEach(t => t.stop())
    const rate = ctx.sampleRate
    void ctx.close().catch(() => {})
    if (!keep || !gate.heard) { resolveEnded(null); return null }
    const total = chunks.reduce((n, c) => n + c.length, 0)
    const all = new Float32Array(total)
    let o = 0
    for (const c of chunks) { all.set(c, o); o += c.length }
    const wav = encodeWav(downsample(all, rate, WAV_RATE), WAV_RATE)
    const blob = new Blob([wav as unknown as BlobPart], { type: 'audio/wav' })
    resolveEnded(blob)
    return blob
  }

  proc.onaudioprocess = (e: AudioProcessingEvent) => {
    if (done) return
    const frame = new Float32Array(e.inputBuffer.getChannelData(0))
    chunks.push(frame)
    const level = rms(frame)
    opts.onLevel?.(level)
    const frameMs = (frame.length / ctx.sampleRate) * 1000
    const silent = gate.push(level, frameMs)
    if ((opts.autoStop && silent) || Date.now() - started >= maxMs) finish(true)
  }
  src.connect(proc)
  proc.connect(ctx.destination)

  return {
    stop: async () => { const b = finish(true); return b ?? (await ended) },
    cancel: () => { finish(false) },
    ended,
  }
}
