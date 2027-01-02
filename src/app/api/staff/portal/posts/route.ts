export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** M180c — a staff member's own post drafts: list them, or add one. There is no way here to approve, schedule or publish. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateForm, zFormFile, zFormText } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { noticeNow } from '@/lib/staff/notices-store'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { draftPost, myDrafts } from '@/lib/social/staff-draft'

const Form = z.object({ platform: zFormText, caption: zFormText, file: zFormFile }).passthrough(), MAX = 3 * 1024 * 1024
async function _GET() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const [drafts, items] = await Promise.all([myDrafts(me), allRows(supabaseAdmin.from('pos_products').select('id, name').eq('business_id', me.business_id).eq('is_active', true).is('deleted_at', null).order('name').order('id'))])
  if (items.error) throw new Error('pos_products read failed: ' + items.error.message)
  return NextResponse.json({ drafts, items: items.data ?? [] })
}
async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateForm(req, Form)
  if ('error' in parsed) return parsed.error
  const f = parsed.data
  if (!(f.file instanceof Blob) || !f.file.size || f.file.size > MAX) return NextResponse.json({ error: 'Pick a photo under 3 MB.' }, { status: 400 })
  const r = await draftPost(me, { platform: String(f.platform), caption: String(f.caption), photo: new Uint8Array(await f.file.arrayBuffer()) })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  await noticeNow(me.business_id)
  return NextResponse.json(r, { status: 201 })
}
export const GET = withErrorCapture('staff/portal/posts', _GET)
export const POST = withErrorCapture('staff/portal/posts', _POST)
