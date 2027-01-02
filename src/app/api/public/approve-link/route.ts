export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** M188 — look at, or approve, the one decision a signed link is for. POST only: nothing that merely opens an address can reach either. Middleware limits how often. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { approveFrom, lookAt } from '@/lib/decisions/approve-link'

const Body = z.object({ token: z.string().min(20).max(120), press: z.boolean().optional() })
async function _POST(req: Request) {
  const p = await validateBody(req, Body); if ('error' in p) return p.error
  const say = (b: unknown, status = 200) => NextResponse.json(b, { status, headers: { 'Cache-Control': 'no-store' } })
  try { return say(p.data.press === true ? { state: await approveFrom(p.data.token) } : await lookAt(p.data.token)) }
  catch (e) { console.error('[approve-link]', (e as Error).message); return say({ error: 'unread' }, 500) }
}
export const POST = withErrorCapture('public/approve-link', _POST)
