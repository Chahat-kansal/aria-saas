export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateForm, zFormFile, zFormText } from '@/lib/api/validate'
import { chatActor, sayPhoto } from '@/lib/staff/chat'
import { noticeNow } from '@/lib/staff/notices-store'

/** TEAM-2 — one photo into a chat. Made small on the phone first; kept in the private bucket and opened by a short-lived link. */
const Form = z.object({ thread: zFormText, caption: zFormText.optional(), as: zFormText.optional(), file: zFormFile }).passthrough()
const MAX = 3 * 1024 * 1024

async function _POST(req: Request) {
  const parsed = await validateForm(req, Form)
  if ('error' in parsed) return parsed.error
  const f = parsed.data
  const who = await chatActor(String(f.as ?? '') === 'owner')
  if (!who.ok) return NextResponse.json({ error: who.error }, { status: who.status })
  if (!(f.file instanceof Blob) || !f.file.size || f.file.size > MAX) return NextResponse.json({ error: 'Pick a photo under 3 MB.' }, { status: 400 })
  const r = await sayPhoto(who.actor, String(f.thread), new Uint8Array(await f.file.arrayBuffer()), String(f.caption ?? ''))
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await noticeNow(who.actor.business_id)
  return NextResponse.json(r, { status: 201 })
}
export const POST = withErrorCapture('staff/portal/chat/photo', _POST)
