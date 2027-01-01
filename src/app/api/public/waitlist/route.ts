export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-BOOK (M199) — for guests: join from the booking page, see your place, answer an offer, leave. No other guest is ever shown. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { clientIp, rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { requireTurnstile } from '@/lib/security/turnstile'
import { answer, guestWait, join, loadWait } from '@/lib/bookings/waitlist'

const Join = z.object({ business_id: z.string().uuid(), name: z.string().max(200), phone: z.string().max(30), party: z.number().int(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/), service_id: z.string().uuid().nullish(), turnstile_token: z.string().nullish() })
const Answer = z.object({ token: z.string().max(100), answer: z.enum(['yes', 'no', 'leave']), deposit_cents: z.number().int().nullish() })

async function _GET(req: Request) {
  const q = validateQuery(req, z.object({ token: z.string().max(100) }).passthrough()); if ('error' in q) return q.error
  const w = await guestWait(q.params.get('token') ?? ''); return w ? NextResponse.json({ waiting: w }) : NextResponse.json({ error: 'Not found' }, { status: 404 })
}
async function _POST(req: Request) {
  const parsed = await validateBody(req, Join); if ('error' in parsed) return parsed.error
  const b = parsed.data, ip = clientIp(req), rl = await rateLimit(`waitlist:${ip}:${b.business_id}`, 5, 900, { failClosed: false }); if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const denied = await requireTurnstile(b.turnstile_token ?? undefined, ip); if (denied) return denied
  const { data, error } = await supabaseAdmin.from('businesses').select('id').eq('id', b.business_id).eq('is_active', true).eq('bookings_enabled', true).maybeSingle()
  if (error) return NextResponse.json({ error: 'We could not reach the waitlist. Please try again.' }, { status: 500 })
  if (!data || !(await loadWait(b.business_id)).on) return NextResponse.json({ error: 'This venue has no waitlist.' }, { status: 404 })
  const r = await join(b.business_id, { kind: 'online', name: b.name, phone: b.phone, party: b.party, date: b.date, time: b.time, service_id: b.service_id ?? null })
  return r.ok ? NextResponse.json({ ok: true, token: r.token, place: r.place }) : NextResponse.json({ error: r.error }, { status: r.status })
}
async function _PATCH(req: Request) {
  const parsed = await validateBody(req, Answer); if ('error' in parsed) return parsed.error
  const rl = await rateLimit(`waitlist-answer:${clientIp(req)}`, 30, 900, { failClosed: false }); if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const r = await answer(parsed.data.token, parsed.data.answer, parsed.data.deposit_cents ?? null); return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
}
export const GET = withErrorCapture('public/waitlist', _GET)
export const POST = withErrorCapture('public/waitlist', _POST)
export const PATCH = withErrorCapture('public/waitlist', _PATCH)
