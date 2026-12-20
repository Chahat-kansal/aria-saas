export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { buildWeeklyRecap } from '@/lib/aria/proactive/recap'
import { selectTts } from '@/lib/voice/select'

/**
 * PARITY-12 P5 — GET /api/owner/recap → { text, period, facts, audio: { available, provider } }.
 * The weekly recap, built now from the canonical figures ($0, no model call). AUDIO: the client sends `text`
 * to the existing owner read-aloud route (POST /api/voice/tts — rate-limited, cost-logged); when no TTS
 * provider key is set, `audio.available` is false and the text IS the recap. Nothing is synthesised here.
 */
async function _GET(_req: Request, _ctx: unknown, { businessId }: { businessId: string }) {
  const recap = await buildWeeklyRecap(businessId)
  const tts = selectTts(process.env, 'en-AU')
  return NextResponse.json({ ...recap, audio: { available: !!tts, provider: tts?.id ?? null } })
}

export const GET = withBusinessContext('owner/recap', _GET)
