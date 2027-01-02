export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { resolveMembership } from '@/lib/access/membership'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { listDid, listUndo, loadBook, missed, MOST_LESSONS, saveBook, writeDid, type Book } from '@/lib/owner-phone/helper-store'
import { readName, readShown } from '@/lib/owner-phone/teach'
import { answered, giveTrust, isRope, trustKey } from '@/lib/owner-phone/trust'

// ARIA-PHONE-9 — Aria's own notebook for the owner's phone. Owner only. Nothing here acts on the shop.
//   GET  ?business_id              → { rope, trust, lessons, did, undo, calls }
//   GET  ?business_id&missed=1     → { say, waiting, done, did }   what happened in the last day, from the records, no model
//   POST { op:'rope', rope } | { op:'said', at, words, yes } | { op:'always', key, on } | { op:'teach', name, steps } | { op:'forget', id } | { op:'did', … }
const Query = z.object({ business_id: z.string().optional(), missed: z.string().optional() }).passthrough()
const Body = z.discriminatedUnion('op', [
  z.object({ op: z.literal('rope'), business_id: z.string(), rope: z.string() }),
  z.object({ op: z.literal('said'), business_id: z.string(), at: z.string().max(600), words: z.string().max(200), yes: z.boolean() }),
  z.object({ op: z.literal('always'), business_id: z.string(), key: z.string().max(200), on: z.boolean() }),
  z.object({ op: z.literal('teach'), business_id: z.string(), name: z.string().max(120), steps: z.array(z.record(z.string(), z.unknown())).min(1).max(40) }),
  z.object({ op: z.literal('forget'), business_id: z.string(), id: z.string().max(60) }),
  z.object({ op: z.literal('did'), business_id: z.string(), goal: z.string().min(1).max(1200), where: z.enum(['aria', 'web']), how: z.enum(['done', 'stopped', 'stuck', 'lost']), say: z.string().max(1200), steps: z.array(z.string().max(700)).max(40) }),
])
const NO_STORE = { headers: { 'Cache-Control': 'private, no-store' } }, no = (error: string, status: number) => NextResponse.json({ error }, { status })
const owner = async (id: string | undefined) => { const c = await ownerRouteContext(id); return !c.ok ? c : (await resolveMembership(c.userId, c.businessId))?.is_owner ? c : { ok: false as const, res: no('Forbidden', 403) } }

async function _GET(req: Request) {
  const v = validateQuery(req, Query); if ('error' in v) return v.error
  const c = await owner(v.data.business_id); if (!c.ok) return c.res
  const id = c.businessId
  if (v.data.missed) {
    const since = new Date(Date.now() - 86400_000).toISOString()
    const [w, t, did] = await Promise.all([
      supabaseAdmin.from('aria_autopilot_actions').select('title, expires_at').eq('business_id', id).eq('status', 'pending').order('created_at', { ascending: false }).limit(60),
      supabaseAdmin.from('aria_user_tasks').select('title, status').eq('business_id', id).in('status', ['done', 'failed']).gte('completed_at', since).order('completed_at', { ascending: false }).limit(20),
      listDid(id, since),
    ])
    if (w.error) console.error('[owner/helper] waiting not read:', w.error.message)
    if (t.error) console.error('[owner/helper] jobs not read:', t.error.message)
    const waiting = w.error ? null : (w.data ?? []).filter(x => !x.expires_at || Date.parse(String(x.expires_at)) > Date.now()).map(x => ({ title: String(x.title ?? 'Something needs you') })).filter((x, i, l) => l.findIndex(y => y.title === x.title) === i) /* the same question twice is one, as on the home screen */, done = t.error ? null : (t.data ?? []).map(x => ({ title: String(x.title), failed: x.status === 'failed' }))
    return NextResponse.json({ say: missed({ waiting, done, did }), waiting, done, did }, NO_STORE)
  }
  const [book, did, undo] = await Promise.all([loadBook(id), listDid(id), listUndo(id)])
  if (!book) return no('unavailable', 503)
  return NextResponse.json({ ...book, did, undo, calls: !!(process.env.PLIVO_AUTH_ID && process.env.PLIVO_AUTH_TOKEN && process.env.PLIVO_FROM_NUMBER) }, NO_STORE)
}

async function _POST(req: Request) {
  const v = await validateBody(req, Body); if ('error' in v) return v.error
  const c = await owner(v.data.business_id); if (!c.ok) return c.res
  const rl = await rateLimit('owner-helper:' + c.businessId, 240, 3600, { failClosed: false }); if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const b = v.data
  if (b.op === 'did') return await writeDid({ businessId: c.businessId, userId: c.userId, goal: b.goal.slice(0, 300), where: b.where, how: b.how, say: b.say, steps: b.steps }) ? NextResponse.json({ ok: true }) : no('This could not be written down.', 503)
  const book = await loadBook(c.businessId); if (!book) return no('This could not be read, so nothing was changed.', 503)
  let next: Book = book, more: object = {}
  if (b.op === 'rope') { if (!isRope(b.rope)) return no('Choose one of the three.', 400); next = { ...book, rope: b.rope } }
  else if (b.op === 'said') {
    const key = trustKey(b.at, b.words); if (!key) return NextResponse.json({ ok: true, key: null })
    next = { ...book, trust: answered(book.trust, key, b.yes) }; const t = next.trust.find(x => x.key === key); more = { key, n: t?.n ?? 0, always: t?.always ?? false }
  } else if (b.op === 'always') { const t = giveTrust(book.trust, b.key, b.on); if (!t) return no('She has to ask you a few more times first.', 409); next = { ...book, trust: t } }
  else if (b.op === 'teach') {
    const name = readName(b.name), steps = readShown(b.steps); if (!name || !steps.length) return no('There was nothing to keep.', 400)
    const old = book.lessons.find(l => l.name.toLowerCase() === name.toLowerCase()); if (!old && book.lessons.length >= MOST_LESSONS) return no('She knows ' + MOST_LESSONS + ' jobs already. Forget one first.', 409)
    const lesson = { id: old?.id ?? randomUUID(), name, steps, at: new Date().toISOString() }; next = { ...book, lessons: [lesson, ...book.lessons.filter(l => l !== old)] }; more = { lesson }
  } else { if (!book.lessons.some(l => l.id === b.id)) return no('Not found', 404); next = { ...book, lessons: book.lessons.filter(l => l.id !== b.id) } }
  return await saveBook(c.businessId, next) ? NextResponse.json({ ok: true, ...more }) : no('This was not saved. Try again.', 503)
}
export const GET = withErrorCapture('owner/helper', _GET)
export const POST = withErrorCapture('owner/helper', _POST)
