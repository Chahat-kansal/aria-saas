export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { put } from '@vercel/blob'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { storePrivateFile } from '@/lib/storage/private-files'
import { z } from 'zod'
import { parseForm, zFormFile, zFormText } from '@/lib/api/validate'

// M21 B6 — the multipart fields this route reads. Unknown fields are kept.
const RouteForm = z.object({ file: zFormFile.optional(), itemId: zFormText.optional() }).passthrough()

export async function POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const fp = await parseForm(req, RouteForm)
  if ('error' in fp) return fp.error
  const form = fp.form
  if (!form) return NextResponse.json({ error: 'Invalid form data' }, { status: 400 })

  const file = form.get('file') as File | null
  const itemId = form.get('itemId') as string | null
  if (!file || !itemId) return NextResponse.json({ error: 'file and itemId required' }, { status: 400 })

  // Verify user owns the business this compliance item belongs to
  const { data: item } = await supabaseAdmin.from('compliance_items').select('business_id').eq('id', itemId).maybeSingle()
  if (!item) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', item.business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // FIX-SAFETY-1 P3 — compliance documents (licences, certificates) are private: the bytes go to the
  // private `reports` bucket and document_url holds an owner-checked app path. A file type the bucket
  // does not allow yet keeps the previous public-blob behaviour, so no upload is lost (RULE 0) —
  // widening the bucket's allowed types is PARKED in docs/aria/RUN-FIX-SAFETY-1.md.
  let url: string
  const stored = await storePrivateFile({
    area: 'compliance',
    scope: { kind: 'business', id: item.business_id as string },
    fileName: itemId + '-' + Date.now() + '-' + file.name,
    body: file,
    contentType: file.type,
  })
  if (stored.ok) {
    url = stored.appPath
  } else if (stored.reason === 'mime_not_allowed') {
    console.warn('[compliance/upload] PARKED type stays public until the private bucket allows it:', stored.message)
    const blob = await put('compliance/' + itemId + '/' + file.name, file, { access: 'public' })
    url = blob.url
  } else {
    console.error('[compliance/upload] private upload failed:', stored.message)
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 })
  }

  const { error: updErr } = await supabaseAdmin.from('compliance_items').update({ document_url: url }).eq('id', itemId)
  if (updErr) return NextResponse.json({ error: 'Could not record the document: ' + updErr.message }, { status: 500 })

  return NextResponse.json({ url })
}
