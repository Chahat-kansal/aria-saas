export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { FILES_BUCKET, SIGNED_URL_SECONDS, ownedFile, servable } from '@/lib/aria/files/library'

/**
 * PARITY-FEAT-1 P3 (E1–E5, E7) — one library file.
 *
 *   GET     → { url, expires_in: 60, name, mime_type, size_bytes } — a 60-second signed URL to the
 *             private bucket, minted only after the file is proven to be this business's.
 *             `?download=1` makes the browser save it under its original name.
 *   DELETE  ?confirm=1 → REMOVE FROM THE LIBRARY. A soft removal (status 'deleted', deleted_at set):
 *             the row and the stored bytes are kept, nothing is erased. The confirm parameter is
 *             required so no stray request removes a file; the UI asks the owner first.
 */
type Ctx = { params: Promise<{ id: string }> | { id: string } }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function idOf(ctx: Ctx): Promise<string> {
  const p = 'then' in ctx.params ? await ctx.params : ctx.params
  return String(p.id ?? '')
}

async function _GET(req: Request, ctx: Ctx, { businessId: bid }: BusinessContext) {
  const id = await idOf(ctx)
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: f, error } = await ownedFile(bid, id)
  if (error) {
    console.error('[aria/files/id] read failed:', error.message)
    return NextResponse.json({ error: 'That file could not be read.' }, { status: 500 })
  }
  if (!servable(f as never)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const row = f as { storage_path: string; original_name: string; mime_type: string; size_bytes: number }
  const download = new URL(req.url).searchParams.get('download') === '1'
  const { data: signed, error: sErr } = await supabaseAdmin.storage
    .from(FILES_BUCKET)
    .createSignedUrl(row.storage_path, SIGNED_URL_SECONDS, download ? { download: row.original_name } : undefined)
  if (sErr || !signed?.signedUrl) {
    console.error('[aria/files/id] sign failed:', sErr?.message ?? 'no url')
    return NextResponse.json({ error: 'That file could not be opened.' }, { status: 500 })
  }
  return NextResponse.json({ url: signed.signedUrl, expires_in: SIGNED_URL_SECONDS, name: row.original_name, mime_type: row.mime_type, size_bytes: row.size_bytes })
}

async function _DELETE(req: Request, ctx: Ctx, { businessId: bid }: BusinessContext) {
  const id = await idOf(ctx)
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (new URL(req.url).searchParams.get('confirm') !== '1') {
    return NextResponse.json({ error: 'Removing a file needs confirm=1.' }, { status: 400 })
  }
  const { data, error } = await supabaseAdmin
    .from('aria_tenant_files')
    .update({ status: 'deleted', deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('business_id', bid)
    .is('deleted_at', null)
    .select('id')
    .maybeSingle()
  if (error) {
    console.error('[aria/files/id] remove failed:', error.message)
    return NextResponse.json({ error: 'The file was not removed. Try again.' }, { status: 500 })
  }
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ ok: true, removed: id })
}

export const GET = withBusinessContext('aria/files/id', _GET)
export const DELETE = withBusinessContext('aria/files/id', _DELETE)
