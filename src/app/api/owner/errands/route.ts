export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { resolveMembership } from '@/lib/access/membership'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { readCapabilitySettings } from '@/lib/aria/capabilities'
import { resolveBrowserProvider } from '@/lib/browser-helper/providers'
import { readStep } from '@/lib/owner-phone/do-it'
import { createErrand, errandView, runErrand } from '@/lib/errands/runner'

// ARIA-PHONE-7 — errands on the web, for the owner's phone.
//   GET  ?business_id → { connected, allowed, errands[] }   the last ten, as they stand now
//   POST { business_id, errand } → 202 { id }               starts one; it carries on with the phone closed (up to about 4 minutes)
//   POST { business_id, stop: id } → { ok }                 stops before the next move
// Owner only. Six an hour, one at a time. Nothing is ever paid, confirmed or signed in to (lib/errands/guard).
const Query = z.object({ business_id: z.string().optional() }).passthrough()
const Body = z.object({ business_id: z.string(), errand: z.record(z.string(), z.unknown()).optional(), stop: z.string().uuid().optional() }).passthrough()
const NO_STORE = { 'Cache-Control': 'private, no-store' }
const owner = async (id: string | undefined) => {
  const c = await ownerRouteContext(id)
  if (!c.ok) return c
  return (await resolveMembership(c.userId, c.businessId))?.is_owner ? c : { ok: false as const, res: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
}
const recent = (id: string) => supabaseAdmin.from('aria_action_log').select('id, before_state, after_state, executed_at').eq('business_id', id).eq('action_type', 'errand').order('executed_at', { ascending: false }).limit(10)

async function _GET(req: Request) {
  const v = validateQuery(req, Query)
  if ('error' in v) return v.error
  const c = await owner(v.data.business_id)
  if (!c.ok) return c.res
  const [s, r] = await Promise.all([readCapabilitySettings(c.businessId), recent(c.businessId)])
  if (r.error) { console.error('[owner/errands] read failed:', r.error.message); return NextResponse.json({ error: 'unavailable' }, { status: 503 }) }
  return NextResponse.json({ connected: !!resolveBrowserProvider(), allowed: s.capabilities.errands, errands: (r.data ?? []).map(x => errandView(x)) }, { headers: NO_STORE })
}

async function _POST(req: Request) {
  const v = await validateBody(req, Body)
  if ('error' in v) return v.error
  const c = await owner(v.data.business_id)
  if (!c.ok) return c.res
  const rows = await recent(c.businessId)
  if (rows.error) return NextResponse.json({ error: 'Your errands could not be read, so nothing was started.' }, { status: 503 })
  if (v.data.stop) {
    const row = (rows.data ?? []).find(x => x.id === v.data.stop)
    if (!row) return NextResponse.json({ error: 'That errand was not found.' }, { status: 404 })
    if (errandView(row).status !== 'running') return NextResponse.json({ ok: true })
    const { error } = await supabaseAdmin.from('aria_action_log').update({ after_state: { ...(row.after_state as Record<string, string>), status: 'stopping' } }).eq('id', row.id).eq('business_id', c.businessId)
    return error ? NextResponse.json({ error: 'It could not be stopped. Try again.' }, { status: 503 }) : NextResponse.json({ ok: true })
  }
  const step = readStep({ ...v.data.errand, do: 'errand' })
  if (step?.do !== 'errand') return NextResponse.json({ error: 'Say what the errand is.' }, { status: 400 })
  const caps = await readCapabilitySettings(c.businessId)
  // an unreadable switch is not a yes
  if (!caps.readable || !caps.capabilities.errands) return NextResponse.json({ error: 'Errands on the web are turned off.', need: 'allow' }, { status: 409 })
  if (!resolveBrowserProvider()) return NextResponse.json({ error: 'Aria has no browser connected yet.', need: 'browser' }, { status: 409 })
  if ((rows.data ?? []).some(x => ['running', 'stopping'].includes(errandView(x).status))) return NextResponse.json({ error: 'One errand at a time. The other one is still going.' }, { status: 409 })
  const rl = await rateLimit('errands:' + c.businessId, 6, 3600, { failClosed: true })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const { data: b, error: bErr } = await supabaseAdmin.from('businesses').select('timezone').eq('id', c.businessId).maybeSingle()
  // the errand can run without it, on Melbourne time
  if (bErr) console.error('[owner/errands] time zone read failed:', bErr.message)
  let today: string
  try { today = new Date().toLocaleDateString('en-AU', { timeZone: String(b?.timezone ?? '') || 'Australia/Melbourne', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) } catch { today = new Date().toDateString() }
  const id = await createErrand({ businessId: c.businessId, userId: c.userId, ask: step })
  if (!id) return NextResponse.json({ error: 'The errand could not be recorded, so it did not start.' }, { status: 503 })
  waitUntil(runErrand({ id, businessId: c.businessId, ask: step, today }).catch(e => console.error('[owner/errands] run failed:', (e as Error).message)))
  return NextResponse.json({ id }, { status: 202, headers: NO_STORE })
}
export const GET = withErrorCapture('owner/errands', _GET)
export const POST = withErrorCapture('owner/errands', _POST)
