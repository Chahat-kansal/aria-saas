export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { venueToday } from '@/lib/staff/schedule-week'
import { BUCKET, DOC_TYPES, docPath, expiryState, loadStaffDocs } from '@/lib/staff/staff-docs'
import { z } from 'zod'
import { validateForm, zFormFile, zFormText } from '@/lib/api/validate'

// TEAM-1 — a staff member's own certificates. They add; only the owner marks one as checked.
const DocForm = z.object({ document_type: zFormText, document_name: zFormText.optional(), expiry_date: zFormText.optional(), file: zFormFile.optional() }).passthrough()
const MAX_BYTES = 4 * 1024 * 1024
/** By the file's own first bytes, not the name or type the phone claims. */
function kindOf(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf'
  return null
}

async function _GET(_req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const today = venueToday(await resolveBusinessTimezone(me.business_id))
  const docs = await loadStaffDocs(me.business_id, me.staff_member_id)
  return NextResponse.json({ documents: docs.map(d => ({ ...d, ...expiryState(d.expiry, today), type_label: DOC_TYPES[d.type as keyof typeof DOC_TYPES] ?? 'Training' })), types: DOC_TYPES })
}

async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateForm(req, DocForm)
  if ('error' in parsed) return parsed.error
  const f = parsed.data, type = String(f.document_type)
  if (!(type in DOC_TYPES)) return NextResponse.json({ error: 'Pick what kind of certificate it is.' }, { status: 400 })
  const expiry = f.expiry_date ? String(f.expiry_date) : null
  if (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return NextResponse.json({ error: 'The expiry date could not be read.' }, { status: 400 })
  const id = randomUUID(), file = f.file instanceof Blob && f.file.size > 0 ? f.file : null
  if (file) {
    if (file.size > MAX_BYTES) return NextResponse.json({ error: 'That file is over 4 MB. Take a smaller photo.' }, { status: 400 })
    const bytes = new Uint8Array(await file.arrayBuffer()), kind = kindOf(bytes)
    if (!kind) return NextResponse.json({ error: 'Use a photo (JPG or PNG) or a PDF.' }, { status: 400 })
    const { error } = await supabaseAdmin.storage.from(BUCKET).upload(docPath(me.business_id, me.staff_member_id, id), bytes, { contentType: kind, upsert: false })
    if (error) return NextResponse.json({ error: 'The photo could not be saved. Please try again.' }, { status: 500 })
  }
  const { error } = await supabaseAdmin.from('staff_documents').insert({
    id, business_id: me.business_id, staff_id: me.staff_member_id, document_type: type,
    document_name: String(f.document_name ?? '').trim().slice(0, 120) || DOC_TYPES[type as keyof typeof DOC_TYPES], expiry_date: expiry,
    file_url: file ? '/api/staff/documents/file?id=' + id : null, file_size: file?.size ?? null, is_verified: false,
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, id }, { status: 201 })
}

export const GET = withErrorCapture('staff/portal/documents', _GET)
export const POST = withErrorCapture('staff/portal/documents', _POST)
