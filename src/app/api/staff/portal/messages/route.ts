export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { getInbox, markRead, getActiveAnnouncements, sendStaffMessage, HANDOVER } from '@/lib/staff/messages'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { z } from 'zod'
import { validateOptionalBody, zId } from '@/lib/api/validate'

// M21 B6 — staff inbox: mark read (message_id) and reply (reply_to_id, body).
const PortalMessageBody = z.object({
  message_id: zId.nullish(), reply_to_id: zId.nullish(), body: z.string().nullish(), handover: z.boolean().nullish(),
}).passthrough()

async function _GET(_req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [messages, announcements] = await Promise.all([
    getInbox(identity.business_id, identity.staff_member_id),
    getActiveAnnouncements(identity.business_id),
  ])

  // STAFF-MSG-FIX — no longer auto-marks on load (that broke the unread indicator). Messages
  // stay unread until the staff OPENS one (PATCH below sets read_at).
  return NextResponse.json({ messages, announcements })
}

// STAFF-MSG-FIX PART 1 — mark a single message read when the staff opens it.
async function _PATCH(req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bodyParse = await validateOptionalBody(req, PortalMessageBody)
  if ('error' in bodyParse) return bodyParse.error
  const { message_id } = bodyParse.data as { message_id?: string }
  if (!message_id) return NextResponse.json({ error: 'message_id required' }, { status: 400 })

  // TEAM-1 — a message to the whole team is marked read for this person only.
  const r = await markRead(identity.business_id, identity.staff_member_id, message_id)
  if (r.error) return NextResponse.json({ error: r.error }, { status: r.status ?? 500 })
  return NextResponse.json({ ok: true })
}

// STAFF-MSG-FIX PART 2 — reply to a message (staff → original sender), scoped to the business.
async function _POST(req: Request) {
  const identity = await resolvePortalIdentity()
  if (!identity) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bodyParse = await validateOptionalBody(req, PortalMessageBody)
  if ('error' in bodyParse) return bodyParse.error
  const { reply_to_id, body } = bodyParse.data as { reply_to_id?: string; body?: string }
  const text = String(body ?? '').trim()
  // TEAM-1 — a handover note goes to the team's inbox and to the home screen of whoever is on next. In the app only: no text, no email.
  if (bodyParse.data.handover === true) {
    if (!text) return NextResponse.json({ error: 'Write the handover first.' }, { status: 400 })
    const id = await sendStaffMessage({ businessId: identity.business_id, senderId: identity.staff_member_id, recipientId: null, subject: HANDOVER, body: text.slice(0, 1000), isBroadcast: true })
    return id ? NextResponse.json({ ok: true, id }) : NextResponse.json({ error: 'The handover was not saved. Please try again.' }, { status: 500 })
  }
  if (!reply_to_id || !text) return NextResponse.json({ error: 'reply_to_id and body required' }, { status: 400 })

  // Look up the original message — scoped to this staff member's business (no cross-business).
  const { data: orig, error: origErr } = await supabaseAdmin.from('staff_messages')
    .select('id, sender_id, subject, is_broadcast')
    .eq('id', reply_to_id)
    .eq('business_id', identity.business_id)
    .maybeSingle()
  if (origErr) return NextResponse.json({ error: origErr.message }, { status: 500 })
  if (!orig) return NextResponse.json({ error: 'Message not found' }, { status: 404 })
  // A one-way message with no sender (pure announcement-style broadcast) can't be replied to.
  if (!orig.sender_id) return NextResponse.json({ error: 'This message is one-way and cannot be replied to' }, { status: 400 })

  const baseSubject = String(orig.subject ?? '').replace(/^re:\s*/i, '').trim()
  const subject = (baseSubject ? `Re: ${baseSubject}` : 'Re: (no subject)').slice(0, 200)

  // sender_id is set from the verified identity (never client input) → can't impersonate.
  const id = await sendStaffMessage({
    businessId: identity.business_id,
    senderId: identity.staff_member_id,
    recipientId: String(orig.sender_id),
    subject,
    body: text,
    isBroadcast: false,
  })
  if (!id) return NextResponse.json({ error: 'Failed to send reply' }, { status: 500 })
  return NextResponse.json({ ok: true, id })
}

export const GET = withErrorCapture('staff/portal/messages', _GET)
export const PATCH = withErrorCapture('staff/portal/messages', _PATCH)
export const POST = withErrorCapture('staff/portal/messages', _POST)
