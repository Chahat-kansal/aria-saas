export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { capabilityAllowed, capabilityOffText } from '@/lib/aria/capabilities'
import { NextResponse } from 'next/server'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { limit } from '@/lib/rate-limit'
import { selectTts } from '@/lib/voice/select'
import { voiceHealth, workingVoiceEnv } from '@/lib/voice/health'
import { isVoiceLanguage, DEFAULT_VOICE_LANGUAGE } from '@/lib/voice/languages'
import { VoiceProviderError } from '@/lib/voice/types'
import { logVoiceCall, voiceModelFor } from '@/lib/voice/log'
import { ttsCostMicros } from '@/lib/voice/pricing'
import { speakableText } from '@/lib/voice/speakable'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// Wide on purpose (M21 house rule): the handler answers for a missing/odd field itself.
const TtsBody = z.object({ text: z.unknown().optional(), language: z.unknown().optional(), voice: z.unknown().optional(), speed: z.unknown().optional() }).passthrough()

/**
 * VOICE-1 — POST /api/voice/tts { text, language?, voice?, speed? } → audio (streamed).
 * Owner-authenticated read-aloud. It SPEAKS text the owner's surface already shows — it writes no
 * words of its own, so it adds no new place for a model to answer an allergen, price or stock
 * question (RULE 6): whatever Ask's guards allowed onto the screen is what is spoken, nothing more.
 * 404 `no_provider` → the client keeps window.speechSynthesis.
 */
export const POST = withBusinessContext('voice/tts', async (req: Request, _ctx, { businessId }) => {
  const rl = await limit('voice:tts:' + businessId, { requests: 60, window: '1 m', whenDown: 'refuse' })
  if (!rl.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  // PARITY-14+15 P2 — the owner's Premium voice switch. 403 voice_off → the client keeps the phone's own voice.
  if (!(await capabilityAllowed(businessId, 'voice'))) return NextResponse.json({ error: 'voice_off', message: capabilityOffText('voice') }, { status: 403 })
  const parsed = await validateOptionalBody(req, TtsBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const text = speakableText(typeof body.text === 'string' ? body.text : '')
  if (!text) return NextResponse.json({ error: 'text required' }, { status: 400 })
  const language = isVoiceLanguage(body.language) ? body.language : DEFAULT_VOICE_LANGUAGE
  const tts = selectTts(workingVoiceEnv(process.env, await voiceHealth(process.env)), language)
  if (!tts) return NextResponse.json({ error: 'no_provider', fallback: 'browser' }, { status: 404 })
  const t0 = Date.now()
  try {
    const out = await tts.synthesize(text, {
      language,
      voice: typeof body.voice === 'string' ? body.voice : null,
      speed: typeof body.speed === 'number' ? body.speed : null,
    })
    await logVoiceCall({
      businessId, provider: tts.id, kind: 'tts', model: voiceModelFor(tts.id, 'tts'),
      latencyMs: Date.now() - t0, success: true, costMicros: ttsCostMicros(tts.id, out.chars, language !== 'en-AU'),
      summary: 'read-aloud ' + language + ' ' + out.chars + ' chars',
    })
    return new Response(out.body, {
      headers: { 'Content-Type': out.contentType, 'Cache-Control': 'no-store', 'X-Voice-Provider': tts.id },
    })
  } catch (e) {
    const msg = e instanceof VoiceProviderError ? e.message : 'Speech failed'
    await logVoiceCall({ businessId, provider: tts.id, kind: 'tts', model: voiceModelFor(tts.id, 'tts'), latencyMs: Date.now() - t0, success: false, costMicros: null, error: msg })
    return NextResponse.json({ error: 'provider_error', message: msg, fallback: 'browser' }, { status: 502 })
  }
})
