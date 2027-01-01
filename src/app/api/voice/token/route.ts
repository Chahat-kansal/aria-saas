export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { capabilityAllowed, capabilityOffText } from '@/lib/aria/capabilities'
import { NextResponse } from 'next/server'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { limit } from '@/lib/rate-limit'
import { selectStt } from '@/lib/voice/select'
import { isVoiceLanguage, DEFAULT_VOICE_LANGUAGE } from '@/lib/voice/languages'
import { VoiceProviderError } from '@/lib/voice/types'
import { logVoiceCall } from '@/lib/voice/log'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

const TokenBody = z.object({ language: z.unknown().optional() }).passthrough()

/**
 * VOICE-1 — POST /api/voice/token { language? }. Owner-authenticated. A SHORT-LIVED streaming token
 * for the browser (Deepgram 60 s grant · Azure 10-min token · ElevenLabs single-use token), so the
 * browser can stream audio without ever holding the account key. 404 `no_provider` when nothing is
 * configured — the client keeps the browser's own speech.
 */
export const POST = withBusinessContext('voice/token', async (req: Request, _ctx, { businessId }) => {
  const rl = await limit('voice:token:' + businessId, { requests: 30, window: '1 m', whenDown: 'refuse' })
  if (!rl.ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  // PARITY-14+15 P2 — the owner's Premium voice switch. 403 voice_off → the client keeps the phone's own voice.
  if (!(await capabilityAllowed(businessId, 'voice'))) return NextResponse.json({ error: 'voice_off', message: capabilityOffText('voice') }, { status: 403 })
  const parsed = await validateOptionalBody(req, TokenBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const language = isVoiceLanguage(body.language) ? body.language : DEFAULT_VOICE_LANGUAGE
  const stt = selectStt(process.env, language)
  if (!stt) return NextResponse.json({ error: 'no_provider', fallback: 'browser' }, { status: 404 })
  const t0 = Date.now()
  try {
    const grant = await stt.streamGrant(language)
    await logVoiceCall({ businessId, provider: stt.id, kind: 'token', model: 'token', latencyMs: Date.now() - t0, success: true, costMicros: 0 })
    return NextResponse.json(grant, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    const msg = e instanceof VoiceProviderError ? e.message : 'Could not get a voice token'
    await logVoiceCall({ businessId, provider: stt.id, kind: 'token', model: 'token', latencyMs: Date.now() - t0, success: false, costMicros: 0, error: msg })
    return NextResponse.json({ error: 'provider_error', message: msg, fallback: 'browser' }, { status: 502 })
  }
})
