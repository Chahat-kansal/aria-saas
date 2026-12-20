export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { plivoProvider, plivoListenXml, plivoSayAndHangupXml } from '@/lib/voice/telephony/plivo'
import { parseNumberMap } from '@/lib/voice/telephony/status'
import { readWebhook, publicOrigin, xmlResponse } from '@/lib/voice/telephony/webhook'
import { PHONE_NOT_SET_UP } from '@/lib/voice/telephony/phone-brain'
import { withErrorCapture } from '@/lib/api/with-error-capture'

/**
 * VOICE-1 PHASE 4 — Plivo ANSWER URL for an INBOUND call. Point the Plivo application's Answer URL
 * at https://<app>/api/voice/plivo/answer (POST).
 *
 * Inert: without PLIVO_AUTH_ID/PLIVO_AUTH_TOKEN it answers 404 and does nothing. Every request must
 * carry a valid X-Plivo-Signature-V3 or it is refused (403) — this route is public by necessity.
 * The business is decided by the DIALLED number via PLIVO_NUMBER_MAP, never by anything the caller
 * or the query string says. No recording (recording-consent.ts).
 */
async function _POST(req: Request) {
  const plivo = plivoProvider(process.env.PLIVO_AUTH_ID, process.env.PLIVO_AUTH_TOKEN)
  if (!plivo.available) return NextResponse.json({ error: 'not_configured' }, { status: 404 })
  const { inputs, params } = await readWebhook(req)
  if (!inputs.some(i => plivo.verifyWebhook(i))) return NextResponse.json({ error: 'bad_signature' }, { status: 403 })

  const { map } = parseNumberMap(process.env.PLIVO_NUMBER_MAP)
  const businessId = map.get((params.To ?? '').replace(/\D/g, ''))
  if (!businessId) return xmlResponse(plivoSayAndHangupXml(PHONE_NOT_SET_UP))

  const { data: biz, error } = await supabaseAdmin.from('businesses').select('name').eq('id', businessId).limit(1).maybeSingle()
  if (error) console.error('[voice/plivo/answer] business read failed:', error.message)
  const name = (biz?.name as string | undefined)?.trim()
  const greeting = (name ? 'Hi, you’ve reached ' + name + '. ' : 'Hi. ') + 'I’m Aria, the assistant. How can I help?'
  const action = publicOrigin(req) + '/api/voice/plivo/turn?n=1'
  return xmlResponse(plivoListenXml(greeting, action))
}

export const POST = withErrorCapture('voice/plivo/answer', _POST)
