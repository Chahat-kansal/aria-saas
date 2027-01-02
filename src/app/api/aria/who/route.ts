export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { managerBid } from '@/lib/access/manager-bid'
import { readFeed } from '@/lib/aria/who-feed'
import { startAgain, stopEverything } from '@/lib/aria/stop-all'

/** G3 + M11P3 — who is doing what, and the one stop. The owner, or a manager they linked. */
async function who(): Promise<{ bid: string; userId: string } | NextResponse> {
  const { data: { user } } = await createServerSupabaseClient().auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await managerBid(user.id)
  return bid ? { bid, userId: user.id } : NextResponse.json({ error: 'Only the owner or a manager can see this.' }, { status: 403 })
}
async function _GET() {
  const w = await who()
  return w instanceof NextResponse ? w : NextResponse.json(await readFeed(w.bid), { headers: { 'Cache-Control': 'no-store' } })
}
async function _POST(req: Request) {
  const w = await who()
  if (w instanceof NextResponse) return w
  const b = await validateBody(req, z.object({ action: z.enum(['stop', 'start']) }))
  if ('error' in b) return b.error
  try { await (b.data.action === 'stop' ? stopEverything(w.bid, w.userId) : startAgain(w.bid)) } catch (e) {
    console.error('[aria/who]', b.data.action, 'not saved:', (e as Error).message)
    return NextResponse.json({ error: b.data.action === 'stop' ? 'The stop was not saved, so things may still be running. Try again.' : 'Not saved. Everything is still stopped. Try again.' }, { status: 503 })
  }
  return NextResponse.json(await readFeed(w.bid))
}
export const GET = withErrorCapture('aria/who', _GET)
export const POST = withErrorCapture('aria/who', _POST)
