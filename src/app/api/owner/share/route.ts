export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { saveSharedFiles } from '@/lib/owner-app/share-save'
import { askLandingUrl, sharedText } from '@/lib/owner-app/pwa'
import { z } from 'zod'
import { parseForm, zFormFile, zFormText } from '@/lib/api/validate'

// M21 B6 — the multipart fields this route reads. Unknown fields are kept.
const RouteForm = z.object({ business_id: zFormText.optional(), text: zFormText.optional(), title: zFormText.optional(), url: zFormText.optional(), files: zFormFile.optional() }).passthrough()

// PARITY-14+15 P1 — POST /api/owner/share (multipart: business_id, files[], title, text, url).
// Called by the share page after the service worker caught a share from the phone's share sheet.
// Saves the files to the private library and answers where to land: Ask, files attached, words in the
// composer, NOT sent (the owner presses send).
async function _POST(req: Request) {
  const fp = await parseForm(req, RouteForm)
  if ('error' in fp) return fp.error
  const form = fp.form
  if (!form) return NextResponse.json({ error: 'multipart form required' }, { status: 400 })
  const c = await ownerRouteContext(String(form.get('business_id') ?? ''))
  if (!c.ok) return c.res
  const r = await saveSharedFiles(c.businessId, c.userId, form.getAll('files'))
  const text = sharedText({ title: form.get('title') as string | null, text: form.get('text') as string | null, url: form.get('url') as string | null })
  return NextResponse.json({ file_ids: r.fileIds, skipped: r.skipped, failed: r.failed, landing: askLandingUrl(r.fileIds, text) })
}

export const POST = withErrorCapture('owner/share', _POST)
