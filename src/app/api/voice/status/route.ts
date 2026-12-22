export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { voiceStatus } from '@/lib/voice/status'
import { voiceHealth } from '@/lib/voice/health'

/**
 * VOICE-1 — GET /api/voice/status. Owner-authenticated. Which voice providers are connected, which
 * one serves each language, and what it is estimated to cost. Reports PRESENCE of env vars only —
 * never a value, never a prefix, never a length.
 */
export const GET = withBusinessContext('voice/status', async () => {
  return NextResponse.json(voiceStatus(process.env, await voiceHealth(process.env)))
})
