export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery, zId } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { requireOwner, resolveMembership } from '@/lib/access/membership'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { pushReady } from '@/lib/push/notifyOwner'
import { backFrom, checkShop, endRest, loadRest, startRest, wakeOne } from '@/lib/owner-app/rest-data'
import { resting, type RestDoc } from '@/lib/owner-phone/rest'

const Query = z.object({ business_id: zId, see: z.enum(['now', 'check', 'phone']).optional() }).passthrough()
const Body = z.discriminatedUnion('op', [
  z.object({ op: z.literal('start'), business_id: zId, until: z.enum(['hours', 'morning', 'day']), wake: z.object({ order: z.boolean(), late: z.boolean(), quiet: z.boolean(), open: z.boolean(), refund: z.boolean() }) }),
  z.object({ op: z.literal('end'), business_id: zId }),
])
const shown = (d: RestDoc) => ({ since: d.since, until: d.until, wake: d.wake, woke: d.woke })

async function door(business_id: string | null): Promise<{ userId: string; bid: string; slug: string; name: string } | NextResponse> {
  const c = await ownerRouteContext(business_id); if (!c.ok) return c.res
  const denied = requireOwner(await resolveMembership(c.userId, c.businessId)); if (denied) return denied
  const { data, error } = await supabaseAdmin.from('businesses').select('slug, name').eq('id', c.businessId).maybeSingle()
  if (error || !data) return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  return { userId: c.userId, bid: c.businessId, slug: String(data.slug ?? ''), name: String(data.name ?? '') }
}

/** ARIA-PHONE-7 — GET: whether the owner is off and how it is going; see=check reads the whole shop first; see=phone is what the Android app asks in the background: is the owner off, and is there something to wake them for. */
async function _GET(req: Request) {
  const q = validateQuery(req, Query); if ('error' in q) return q.error
  const c = await door(q.params.get('business_id')); if (c instanceof NextResponse) return c
  const see = q.params.get('see') ?? 'now', now = new Date()
  try {
    if (see === 'check') return NextResponse.json(await checkShop(c.bid, c.slug, c.name, now))
    // the phone or the open page that is asking is as good a clock as the five-minute one
    if (resting(await loadRest(c.bid), now.getTime())) await wakeOne(c.bid, c.slug, c.name, now).catch(e => console.error('[rest] phone:', (e as Error).message))
    const d = await loadRest(c.bid), off = resting(d, now.getTime()), mine = d.user_id === c.userId
    if (see === 'phone') return NextResponse.json({ off: off && mine, wake: off && mine ? d.woke[d.woke.length - 1] ?? null : null })
    const phones = await supabaseAdmin.from('push_subscriptions').select('id', { count: 'exact', head: true }).eq('business_id', c.bid).eq('user_id', c.userId).eq('disabled', false)
    if (phones.error) throw new Error(phones.error.message)
    // one that ran out by itself still has something to tell, until it is read
    const over = !off && d.on && mine ? await backFrom(c.bid, d, now) : null, so = off && mine ? await backFrom(c.bid, d, now) : null
    return NextResponse.json({ off: off && mine ? { ...shown(d), revenue: so?.revenue ?? 0, sales: so?.sales ?? 0 } : null, over, wake: d.wake, alerts: !pushReady() ? 'none' : (phones.count ?? 0) > 0 ? 'on' : 'off' })
  } catch (e) { console.error('[owner/rest]', (e as Error).message); return NextResponse.json({ error: 'The shop could not be read just now.' }, { status: 503 }) }
}
async function _POST(req: Request) {
  const v = await validateBody(req, Body); if ('error' in v) return v.error
  const c = await door(String(v.data.business_id)); if (c instanceof NextResponse) return c
  try {
    if (v.data.op === 'start') return NextResponse.json({ off: { ...shown(await startRest(c.bid, c.userId, c.name, v.data)), revenue: 0, sales: 0 } })
    return NextResponse.json({ back: await endRest(c.bid, c.userId) })
  } catch (e) { console.error('[owner/rest]', (e as Error).message); return NextResponse.json({ error: v.data.op === 'start' ? 'You are not clocked off. Please try again.' : 'That did not go through. Please try again.' }, { status: 503 }) }
}
export const GET = withErrorCapture('owner/rest', _GET)
export const POST = withErrorCapture('owner/rest', _POST)
