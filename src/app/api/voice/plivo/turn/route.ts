export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 45

import { talkRow, talkTurn } from '@/lib/voice/telephony/outbound-talk'
import { NextResponse } from 'next/server'
import { plivoProvider, plivoListenXml, plivoSayAndHangupXml } from '@/lib/voice/telephony/plivo'
import { parseNumberMap } from '@/lib/voice/telephony/status'
import { readWebhook, publicOrigin, xmlResponse } from '@/lib/voice/telephony/webhook'
import { phoneTurn, isGoodbye, PHONE_NOT_SET_UP, MAX_PHONE_TURNS } from '@/lib/voice/telephony/phone-brain'
import { logVoiceCall } from '@/lib/voice/log'
import { withErrorCapture } from '@/lib/api/with-error-capture'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * VOICE-1 PHASE 4 — one caller sentence in (Plivo GetInput speech → `Speech`), one grounded answer
 * out (phone-brain.ts → the guarded website-chat brain), then listen again. Signature-verified like
 * the answer URL. The business is re-derived from the call's own numbers on EVERY turn (To for an
 * inbound call, From for an outbound one — whichever is in PLIVO_NUMBER_MAP) — the query string carries only the turn count and the
 * conversation id, and a conversation id is only ever read back scoped to that business.
 */
async function _POST(req: Request) {
  const plivo = plivoProvider(process.env.PLIVO_AUTH_ID, process.env.PLIVO_AUTH_TOKEN)
  if (!plivo.available) return NextResponse.json({ error: 'not_configured' }, { status: 404 })
  const { inputs, params } = await readWebhook(req)
  if (!inputs.some(i => plivo.verifyWebhook(i))) return NextResponse.json({ error: 'bad_signature' }, { status: 403 })

  const { map } = parseNumberMap(process.env.PLIVO_NUMBER_MAP)
  const digits = (s: string | undefined) => (s ?? '').replace(/\D/g, '')
  // Inbound: the dialled number (To) is ours. Outbound: our number is the caller ID (From). Whichever
  // of the two is in PLIVO_NUMBER_MAP decides the business; the other is the person on the line.
  const toBid = map.get(digits(params.To))
  const inbound = !!toBid
  const businessId = toBid ?? map.get(digits(params.From))
  if (!businessId) return xmlResponse(plivoSayAndHangupXml(PHONE_NOT_SET_UP))
  const caller = inbound ? params.From ?? null : params.To ?? null

  const q = new URL(req.url).searchParams
  const n = Math.max(1, Number(q.get('n')) || 1)
  const c = q.get('c')
  const conversationId = c && UUID.test(c) ? c : null
  const speech = (params.Speech ?? '').trim()
  const d = q.get('d'), talk = d && UUID.test(d) && !inbound ? await talkRow(d) : null
  if (talk && talk.business_id === businessId) {
    const again = publicOrigin(req) + '/api/voice/plivo/turn?n=' + (n + 1) + '&d=' + talk.id
    if (!speech) return xmlResponse(n > MAX_PHONE_TURNS ? plivoSayAndHangupXml('I can’t hear you, so I’ll leave it there. Goodbye.') : plivoListenXml('Sorry, I didn’t catch that. Could you say it again?', again))
    const t = Date.now(), out = await talkTurn(talk, speech)
    await logVoiceCall({ businessId, provider: 'plivo', kind: 'call', model: 'plivo-voice', latencyMs: Date.now() - t, success: true, costMicros: null, summary: 'phone talk ' + n })
    return xmlResponse(out.more ? plivoListenXml(out.reply, again) : plivoSayAndHangupXml(out.reply))
  }
  const next = (cid: string | null) => publicOrigin(req) + '/api/voice/plivo/turn?n=' + (n + 1) + (cid ? '&c=' + cid : '')

  if (n > MAX_PHONE_TURNS) return xmlResponse(plivoSayAndHangupXml('Thanks for calling. For anything else, please call back or visit us in store. Goodbye.'))
  if (!speech) return xmlResponse(plivoListenXml('Sorry, I didn’t catch that. Could you say it again?', next(conversationId)))
  if (isGoodbye(speech)) return xmlResponse(plivoSayAndHangupXml('Thanks for calling. Goodbye.'))

  const t0 = Date.now()
  const out = await phoneTurn({ businessId, speech, conversationId, from: caller })
  await logVoiceCall({
    businessId, provider: 'plivo', kind: 'call', model: 'plivo-voice', latencyMs: Date.now() - t0,
    success: out.keepListening, costMicros: null, summary: 'phone turn ' + n + (inbound ? ' inbound' : ' outbound'),
  })
  return xmlResponse(out.keepListening ? plivoListenXml(out.reply, next(out.conversationId)) : plivoSayAndHangupXml(out.reply))
}

export const POST = withErrorCapture('voice/plivo/turn', _POST)
