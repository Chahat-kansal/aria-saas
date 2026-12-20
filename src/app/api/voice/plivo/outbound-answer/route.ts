export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { plivoProvider, plivoListenXml, plivoSayAndHangupXml } from '@/lib/voice/telephony/plivo'
import { readWebhook, publicOrigin, xmlResponse } from '@/lib/voice/telephony/webhook'
import { OUTBOUND_CALL_KIND } from '@/lib/voice/telephony/outbound'
import { withErrorCapture } from '@/lib/api/with-error-capture'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * VOICE-1 PHASE 4 — the Answer URL Plivo fetches when an APPROVED outbound call connects. It speaks
 * the OWNER'S OWN script, exactly as approved (stored on the decision row) — never model text — then
 * listens in case the person has a question (answered by the guarded customer brain via /turn).
 * Only a decision that was approved and claimed for placing (executed_at set) can be spoken.
 */
async function _POST(req: Request) {
  const plivo = plivoProvider(process.env.PLIVO_AUTH_ID, process.env.PLIVO_AUTH_TOKEN)
  if (!plivo.available) return NextResponse.json({ error: 'not_configured' }, { status: 404 })
  const { inputs } = await readWebhook(req)
  if (!inputs.some(i => plivo.verifyWebhook(i))) return NextResponse.json({ error: 'bad_signature' }, { status: 403 })

  const d = new URL(req.url).searchParams.get('d')
  if (!d || !UUID.test(d)) return xmlResponse(plivoSayAndHangupXml('Sorry, this call cannot continue. Goodbye.'))
  const { data: row, error } = await supabaseAdmin
    .from('aria_autopilot_actions')
    .select('id, kind, status, executed_at, action_data')
    .eq('id', d)
    .limit(1)
    .maybeSingle()
  if (error) console.error('[voice/plivo/outbound-answer] decision read failed:', error.message)
  const script = (row?.action_data as { script?: unknown } | null)?.script
  const ok = row && row.kind === OUTBOUND_CALL_KIND && row.executed_at && (row.status === 'approved' || row.status === 'executed') && typeof script === 'string' && script.trim()
  if (!ok) return xmlResponse(plivoSayAndHangupXml('Sorry, this call cannot continue. Goodbye.'))
  return xmlResponse(plivoListenXml(String(script).trim() + ' If you have a question, just ask now — or say bye.', publicOrigin(req) + '/api/voice/plivo/turn?n=1'))
}

export const POST = withErrorCapture('voice/plivo/outbound-answer', _POST)
