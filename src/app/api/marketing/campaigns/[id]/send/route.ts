export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { noted } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zFlag, zNumeric } from '@/lib/api/validate'
import { notConfirmed, previewOf, SEND_MS } from '@/lib/marketing/reach'
import { peopleFor, runCampaign, sayFor, waitingCount, writeDown, type Campaign } from '@/lib/marketing/campaign-send'

// REACH-1 — show the number first, send it back with the send, and carry on a long list.
const SendBody = z.object({ preview: zFlag.nullish(), confirm_count: zNumeric.nullish(), carry_on: zFlag.nullish(), later: zFlag.nullish(), cancel: zFlag.nullish() }).passthrough()

async function _POST(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: campaign } = await supabaseAdmin.from('campaigns').select('*').eq('id', params.id).maybeSingle()
  if (!campaign) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: biz } = await supabaseAdmin.from('businesses').select('*').eq('id', (campaign as Record<string,unknown>).business_id as string).maybeSingle()
  if (!biz || (biz as Record<string,unknown>).user_id !== user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const c = campaign as Record<string, unknown>
  const b = biz as Record<string, unknown>

  const parsed = await validateOptionalBody(req, SendBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const camp = c as Campaign, until = Date.now() + SEND_MS

  // One send per campaign: a second tap (or a retry after a slow first one) must not text everyone again. Carrying on takes only people not texted yet.
  const carryOn = body.carry_on === true && c.status === 'active'
  if (!carryOn && (c.sent_at || c.status !== 'scheduled')) return NextResponse.json({ error: 'This campaign has already been sent' }, { status: 409 })
  if (c.channel === 'email') return NextResponse.json({ error: 'This campaign is email only, and email campaigns cannot be sent from here yet. Nothing was sent', sent: 0 }, { status: 400 })

  // Takes back a yes for later. The campaign goes back to a draft.
  if (body.cancel) {
    const { data: off, error } = await supabaseAdmin.from('campaigns').update({ scheduled_at: null, recipients_count: null }).eq('id', params.id).eq('status', 'scheduled').is('sent_at', null).select('id')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return off?.length ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'It has already started going out' }, { status: 409 })
  }

  if (carryOn) {
    if (body.preview) return NextResponse.json({ preview: true, carry_on: true, count: await waitingCount(params.id) })
    return NextResponse.json(await runCampaign(camp, b, until))
  }

  // A hand-picked campaign goes to the people picked and nobody else.
  const { people, left_out, picked } = await peopleFor(camp)
  if (picked && !picked.length) return NextResponse.json({ error: 'No customers were chosen for this campaign', sent: 0 }, { status: 400 })
  if (body.preview) return previewOf(people, left_out, sayFor(camp, b))
  const no = notConfirmed(body.confirm_count, people.length)
  if (no) return no

  // SCHEDULED-SEND-1 — yes now, sent later: these people are written down, and the job texts them and nobody else.
  if (body.later) {
    const at = Date.parse(String(c.scheduled_at ?? ''))
    if (!(at > Date.now())) return NextResponse.json({ error: 'That time has passed. Send it now instead', sent: 0 }, { status: 400 })
    const wrong = await writeDown(camp, people)
    if (wrong) return NextResponse.json({ error: 'The list could not be saved, so it will not go out: ' + wrong, sent: 0 }, { status: 500 })
    const { data: on, error } = await supabaseAdmin.from('campaigns').update({ recipients_count: people.length }).eq('id', params.id).eq('status', 'scheduled').is('sent_at', null).select('id')
    if (error) return NextResponse.json({ error: error.message, sent: 0 }, { status: 500 })
    return on?.length ? NextResponse.json({ ok: true, planned: people.length, sent: 0, failed: 0, left: 0, more: false }) : NextResponse.json({ error: 'This campaign has already been sent' }, { status: 409 })
  }

  // BROKEN-WRITES-1 (B12) — 'sending' is not an allowed status; 'active' is. The filter makes this the claim:
  // if the row is no longer waiting to be sent, or cannot be marked, nobody is texted.
  const { data: claimed, error: claimErr } = await supabaseAdmin.from('campaigns').update({
    status: 'active', sent_at: new Date().toISOString(), recipients_count: people.length,
  }).eq('id', params.id).eq('status', 'scheduled').select('id')
  if (claimErr) return NextResponse.json({ error: claimErr.message }, { status: 500 })
  if (!claimed?.length) return NextResponse.json({ error: 'This campaign has already been sent' }, { status: 409 })

  // Everyone is written down before the first text, so a long send can carry on and nobody is texted twice.
  const wrong = await writeDown(camp, people)
  if (wrong) {
    noted(await supabaseAdmin.from('campaigns').update({ status: 'scheduled', sent_at: null, recipients_count: null }).eq('id', params.id), 'campaigns update')
    return NextResponse.json({ error: 'The list could not be saved, so nothing was sent: ' + wrong, sent: 0 }, { status: 500 })
  }
  return NextResponse.json(await runCampaign(camp, b, until))
}

export const POST = withErrorCapture('marketing/campaigns/send', _POST)
