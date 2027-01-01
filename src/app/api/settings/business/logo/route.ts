export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * MS-BRAND (M82-2) — the shop's logo: GET says what is saved, POST saves a new one, DELETE takes it off.
 * Nothing wrote businesses.logo_url before this, though about thirty pages read it. The files go where product photos
 * go (the public pos-images bucket). Only the business's own owner may change it.
 * An older file is left where it is: emails already sent still point at it.
 */
import { randomUUID } from 'crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateForm, zFormFile } from '@/lib/api/validate'
import { getBid } from '@/lib/auth/get-bid'
import { LOGO_FOLDER, receiptLogo } from '@/lib/brand/brand'
import { makeLogoFiles } from '@/lib/brand/logo-files'

const RouteForm = z.object({ file: zFormFile.optional() }).passthrough()
const BUCKET = 'pos-images'
const MAX_BYTES = 5 * 1024 * 1024
const no = (error: string, status: number) => NextResponse.json({ error }, { status })

async function who() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { refused: no('Unauthorized', 401) }
  const bid = await getBid(supabase, user.id)
  if (!bid) return { refused: no('No business', 400) }
  const { data: biz, error } = await supabaseAdmin.from('businesses').select('id, name, logo_url, user_id').eq('id', bid).maybeSingle()
  if (error) return { refused: no('Your logo could not be read. Try again.', 500) }
  if (!biz) return { refused: no('No business', 400) }
  return { userId: user.id, bid, biz, owner: biz.user_id === user.id }
}

async function save(bid: string, userId: string, logo_url: string | null): Promise<string | null> {
  const { data, error } = await supabaseAdmin.from('businesses').update({ logo_url }).eq('id', bid).eq('user_id', userId).select('id')
  return error ? error.message : data?.length ? null : 'no row changed'
}

async function _GET() {
  const w = await who()
  if (w.refused) return w.refused
  const logo_url = (w.biz.logo_url as string | null) ?? null
  return NextResponse.json({ name: w.biz.name, logo_url, receipt_url: receiptLogo(logo_url), can_edit: w.owner })
}

async function _POST(req: Request) {
  const w = await who()
  if (w.refused) return w.refused
  if (!w.owner) return no('Only the owner can change the logo.', 403)
  const fp = await validateForm(req, RouteForm)
  if ('error' in fp) return fp.error
  const file = fp.form.get('file') as File | null
  if (!file || typeof file === 'string') return no('Choose a picture first.', 400)
  if (file.size > MAX_BYTES) return no('That picture is over 5 MB. Choose a smaller one.', 400)
  const made = await makeLogoFiles(Buffer.from(await file.arrayBuffer()))
  if (!made) return no('That file could not be opened. Use a PNG, JPG or WebP picture.', 400)

  const store = supabaseAdmin.storage.from(BUCKET), path = `${LOGO_FOLDER}/${w.bid}/${randomUUID()}.png`
  const up = await Promise.all([
    store.upload(path, made.square, { contentType: 'image/png', upsert: false }),
    store.upload(receiptLogo('/' + path)!.slice(1), made.receipt, { contentType: 'image/png', upsert: false }),
  ])
  const failed = up.find(u => u.error)
  if (failed) { console.error('[logo] upload failed:', failed.error!.message); return no('The logo could not be stored. Nothing was changed. Try again.', 500) }
  const logo_url = store.getPublicUrl(path).data.publicUrl
  const err = await save(w.bid, w.userId, logo_url)
  if (err) { console.error('[logo] not saved:', err); return no('The logo could not be saved. Nothing was changed. Try again.', 500) }
  return NextResponse.json({ ok: true, logo_url, receipt_url: receiptLogo(logo_url) })
}

async function _DELETE() {
  const w = await who()
  if (w.refused) return w.refused
  if (!w.owner) return no('Only the owner can change the logo.', 403)
  const err = await save(w.bid, w.userId, null)
  if (err) { console.error('[logo] not removed:', err); return no('The logo could not be removed. Try again.', 500) }
  return NextResponse.json({ ok: true, logo_url: null, receipt_url: null })
}

export const GET = withErrorCapture('settings/business/logo', _GET)
export const POST = withErrorCapture('settings/business/logo', _POST)
export const DELETE = withErrorCapture('settings/business/logo', _DELETE)
