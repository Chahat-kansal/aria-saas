export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { sendSMS } from '@/lib/clicksend'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { sendStaffMessage, getMessagesForBusiness } from '@/lib/staff/messages'
import { getBid } from '@/lib/auth/get-bid'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ownerRoute } from '@/lib/staff/team-actor'
import { z } from 'zod'
import { validateOptionalBody, zId, zFlag } from '@/lib/api/validate'

// M21 — a staff message (direct or broadcast). The handler keeps its own 'body required'.
const StaffMessageBody = z.object({
  recipient_id: zId.nullish(),
  subject: z.string().nullish(),
  body: z.string().nullish(),
  /** TEAM-5 — true = everyone. Leaving out who it is for used to mean everyone, and texted them all. */
  is_broadcast: zFlag.nullish(),
  /** Text it as well. Only with is_broadcast, and only with the number of people the owner was shown. */
  by_sms: zFlag.nullish(),
  sms_count: z.number().int().nullish(),
}).passthrough()

async function _GET(_req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ messages: [] })
  const messages = await getMessagesForBusiness(bid)
  // How many a message to everyone reaches, for the owner's composer. Numbers only.
  const own = await ownerRoute()
  if ('denied' in own) return NextResponse.json({ messages })
  const t = await team(bid, user.id)
  return NextResponse.json({ messages, reach: { people: t.length, with_mobile: t.filter(p => p.mobile).length } })
}

/** Everyone a message to the whole team goes to: active staff, without the owner's own record. */
async function team(bid: string, ownerId: string): Promise<Array<{ id: string; mobile: string | null }>> {
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,mobile,user_id').eq('business_id', bid).eq('status', 'active')
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return ((data ?? []) as Array<{ id: string; mobile: string | null; user_id: string | null }>).filter(p => p.user_id !== ownerId).map(p => ({ id: p.id, mobile: p.mobile?.trim() || null }))
}

async function _POST(req: Request) {
  // TEAM-5 — it is sent in the owner's name and can text the whole team, so it is the owner's. A till login could send it before.
  const own = await ownerRoute()
  if ('denied' in own) return own.denied
  const { user, bid, db: supabase } = own

  const parsed = await validateOptionalBody(req, StaffMessageBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const isBroadcast = body.is_broadcast === true, to = body.recipient_id ? String(body.recipient_id) : null
  if (isBroadcast && to) return NextResponse.json({ error: 'Pick one person, or everyone. Not both.' }, { status: 400 })
  if (!isBroadcast && !to) return NextResponse.json({ error: 'Pick who this is for. Nothing was sent.' }, { status: 400 })
  if (body.by_sms && !isBroadcast) return NextResponse.json({ error: 'Texting from here is for a message to everyone.' }, { status: 400 })
  const subject = String(body.subject ?? '').trim().slice(0, 200)
  const msgBody = String(body.body ?? '').trim()
  if (!msgBody) return NextResponse.json({ error: 'body required' }, { status: 400 })

  const everyone = isBroadcast ? await team(bid, user.id) : [], phones = everyone.filter(p => p.mobile)
  if (isBroadcast && !everyone.length) return NextResponse.json({ error: 'Nobody else is on your team yet.' }, { status: 400 })
  if (body.by_sms && body.sms_count !== phones.length) return NextResponse.json({ error: `This would text ${phones.length} ${phones.length === 1 ? 'person' : 'people'}. Check the number and send it again.`, with_mobile: phones.length }, { status: 409 })
  if (to) {
    const { data: person, error } = await supabaseAdmin.from('staff_members').select('id').eq('id', to).eq('business_id', bid).limit(1).maybeSingle()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!person) return NextResponse.json({ error: 'That person is not on your team.' }, { status: 404 })
  }

  // Find or create manager staff_members row
  let senderId: string | null = null
  const { data: existing, error: ownErr } = await supabase.from('staff_members')
    .select('id').eq('business_id', bid).eq('user_id', user.id).maybeSingle()
  if (ownErr) return NextResponse.json({ error: ownErr.message }, { status: 500 })
  if (existing) {
    senderId = String(existing.id)
  } else {
    const { data: biz } = await supabase.from('businesses').select('name,owner_name').eq('id', bid).maybeSingle()
    const ownerName = String((biz as { owner_name?: string } | null)?.owner_name ?? 'Manager')
    const { data: created } = must(await supabase.from('staff_members').insert({
      business_id: bid, first_name: ownerName.split(' ')[0],
      last_name: ownerName.split(' ').slice(1).join(' ') || '',
      position: 'Manager', employment_type: 'full_time',
      user_id: user.id, portal_enabled: false, color: '#2D5240',
    }).select('id').single(), 'staff_members insert')
    if (created) senderId = String((created as { id: string }).id)
  }
  if (!senderId) return NextResponse.json({ error: 'Sender not found' }, { status: 500 })

  const id = await sendStaffMessage({
    businessId: bid, senderId,
    recipientId: to,
    subject, body: msgBody, isBroadcast,
  })
  if (!id) return NextResponse.json({ error: 'Failed to send message' }, { status: 500 })
  // The message is in the app first. Then the texts, if the owner chose them: how many went is what came back, not what was tried.
  const sent = body.by_sms ? await Promise.all(phones.map(p => sendSMS(p.mobile!, `${subject ? subject + ': ' : ''}${msgBody.slice(0, 140)}`).then(r => r.ok, () => false))) : []
  return NextResponse.json({ ok: true, id, people: isBroadcast ? everyone.length : 1, texted: sent.filter(Boolean).length, text_failed: sent.filter(x => !x).length, no_mobile: body.by_sms ? everyone.length - phones.length : 0 }, { status: 201 })
}

export const GET = withErrorCapture('staff/messages', _GET)
export const POST = withErrorCapture('staff/messages', _POST)
