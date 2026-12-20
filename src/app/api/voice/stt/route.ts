export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { limit } from '@/lib/rate-limit'
import { selectStt } from '@/lib/voice/select'
import { isVoiceLanguage, DEFAULT_VOICE_LANGUAGE } from '@/lib/voice/languages'
import { VoiceProviderError } from '@/lib/voice/types'
import { logVoiceCall, voiceModelFor } from '@/lib/voice/log'
import { sttCostMicros } from '@/lib/voice/pricing'

/** 60 s of 16 kHz mono 16-bit WAV is ~1.9 MB; 8 MB leaves room for compressed formats. */
export const STT_MAX_BYTES = 8 * 1024 * 1024

/**
 * VOICE-1 — POST /api/voice/stt (multipart: audio, language). Owner-authenticated server dictation.
 * Returns { text, provider }. 404 `no_provider` → the client keeps the browser's own recogniser.
 * The transcript goes back into the composer for the owner to read and send — it is never sent to
 * Aria by this route.
 */
export const POST = withBusinessContext('voice/stt', async (req: Request, _ctx, { businessId }) => {
  const rl = await limit('voice:stt:' + businessId, { requests: 60, window: '1 m' })
  if (!rl.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  const form = await req.formData().catch(() => null)
  const file = form?.get('audio')
  if (!form || !file || typeof file === 'string') return NextResponse.json({ error: 'audio required' }, { status: 400 })
  const lang = form.get('language')
  const language = isVoiceLanguage(lang) ? lang : DEFAULT_VOICE_LANGUAGE
  const stt = selectStt(process.env, language)
  if (!stt) return NextResponse.json({ error: 'no_provider', fallback: 'browser' }, { status: 404 })
  const blob = file as Blob
  if (blob.size === 0) return NextResponse.json({ error: 'empty audio' }, { status: 400 })
  if (blob.size > STT_MAX_BYTES) return NextResponse.json({ error: 'audio too long (max about 60 seconds)' }, { status: 413 })
  const audio = new Uint8Array(await blob.arrayBuffer())
  const t0 = Date.now()
  try {
    const r = await stt.transcribe(audio, { language, mimeType: blob.type || 'audio/wav' })
    await logVoiceCall({
      businessId, provider: stt.id, kind: 'stt', model: voiceModelFor(stt.id, 'stt'),
      latencyMs: Date.now() - t0, success: true, costMicros: sttCostMicros(stt.id, r.durationSec),
      summary: 'dictation ' + language,
    })
    return NextResponse.json({ text: r.text, provider: stt.id, language })
  } catch (e) {
    const msg = e instanceof VoiceProviderError ? e.message : 'Transcription failed'
    await logVoiceCall({ businessId, provider: stt.id, kind: 'stt', model: voiceModelFor(stt.id, 'stt'), latencyMs: Date.now() - t0, success: false, costMicros: null, error: msg })
    return NextResponse.json({ error: 'provider_error', message: msg, fallback: 'browser' }, { status: 502 })
  }
})
