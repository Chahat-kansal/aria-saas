export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { ownerRoute } from '@/lib/staff/team-actor'
import { readSwitches, setSwitch, SWITCH_KEYS } from '@/lib/aria-live/switch-store'

/** ARIA-LIVE-1 — GET: how the ten switches stand. PATCH { key, on }: flip one. Owner only. */
const Body = z.object({ key: z.enum(SWITCH_KEYS), on: z.boolean() })
async function _GET() {
  const own = await ownerRoute()
  if ('denied' in own) return own.denied
  return NextResponse.json({ switches: await readSwitches(own.bid) })
}
async function _PATCH(req: Request) {
  const own = await ownerRoute()
  if ('denied' in own) return own.denied
  const b = await validateBody(req, Body)
  if ('error' in b) return b.error
  const failed = await setSwitch(own.bid, b.data.key, b.data.on)
  if (failed) { console.error('[aria-live/switches]', b.data.key, failed); return NextResponse.json({ error: 'That switch was not saved. Please try again.' }, { status: 500 }) }
  return NextResponse.json({ ok: true, key: b.data.key, on: b.data.on })
}
export const GET = withErrorCapture('aria-live/switches', _GET)
export const PATCH = withErrorCapture('aria-live/switches', _PATCH)
