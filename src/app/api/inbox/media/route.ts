export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { getThread } from '@/lib/inbox/store'
import { fetchMetaMedia } from '@/lib/inbox/meta'

/**
 * INBOX-1 P1 — a WhatsApp photo/file on a thread, streamed through Aria (Meta media needs the access token,
 * which never reaches the browser). Only media that is actually on one of the owner's own threads.
 */
async function _GET(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const u = new URL(req.url)
  const threadId = u.searchParams.get('thread') ?? ''
  const mediaId = u.searchParams.get('id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(threadId) || !/^\d{5,40}$/.test(mediaId)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const row = await getThread(businessId, threadId)
  if (!row || !row.messages.some(m => (m.media ?? []).some(x => x.url === 'wa-media:' + mediaId))) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const file = await fetchMetaMedia(mediaId)
  if (!file) return NextResponse.json({ error: 'WhatsApp media is not available (connect WhatsApp, or it has expired)' }, { status: 404 })
  return new Response(file.body, { headers: { 'content-type': file.type, 'cache-control': 'private, max-age=3600' } })
}

export const GET = withBusinessContext('inbox/media', _GET)
