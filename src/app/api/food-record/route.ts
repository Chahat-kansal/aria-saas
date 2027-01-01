export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { resolveTeamActor, type TeamActor } from '@/lib/staff/team-actor'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, businessToday, ymdDiffDays } from '@/lib/date-au'
import { loadSites } from '@/lib/staff/sites'
import { readHr } from '@/lib/staff/person-hr'
import { KINDS, missing, type Check } from '@/lib/food/record'
import { keepCheck, loadVersions, readEntries, saveList, type Who } from '@/lib/food/record-server'

const day = z.string().regex(/^\d{4}-\d\d-\d\d$/), text = (n: number) => z.string().trim().max(n).nullish(), time = z.string().datetime()
const Query = z.object({ from: day.optional(), to: day.optional() })
const Body = z.object({
  /** Whose login the phone had when it was written. A check is never sent under somebody else's name. */
  me: z.string().uuid(), kept: z.boolean().optional(),
  check: z.object({
    id: z.string().uuid(), kind: z.enum(KINDS), site: z.string().uuid().nullish(), at: time, made_at: time, on: text(60), name: z.string().trim().max(120), side: z.enum(['cold', 'hot', 'frozen']).nullish(), reading: z.number().finite().nullish(), minutes: z.number().int().min(0).max(1440).nullish(),
    step: z.enum(['start', 'to21', 'to5']).nullish(), batch: z.string().uuid().nullish(), supplier: text(120), done: text(500), note: text(500), fixes: z.string().uuid().nullish(), why: text(300), about: z.string().uuid().nullish(), limit: z.number().finite().nullish(),
  }),
})
const name = z.string().trim().min(1).max(60), List = z.object({
  site: z.string().uuid().nullish(),
  places: z.array(z.object({ id: z.string().uuid(), name, side: z.enum(['cold', 'hot', 'frozen']), limit: z.number().min(-60).max(100), times: z.union([z.literal(1), z.literal(2)]) })).max(40),
  tasks: z.array(z.object({ id: z.string().uuid(), name: z.string().trim().min(1).max(100), every: z.enum(['day', 'week']) })).max(60),
})
const say = (error: string, status: number) => NextResponse.json({ error }, { status })

/** The owner, or a person with their own staff login. The shop's shared till login is nobody in particular, so it cannot sign a record. */
async function person(): Promise<{ actor: TeamActor; who: Who } | { no: NextResponse }> {
  const actor = await resolveTeamActor()
  if (!actor) return { no: say('You have been signed out. Sign in and try again.', 401) }
  if (actor === 'not_owner') return { no: say('This is the shared till login. Sign in with your own staff login, so the record has your name.', 403) }
  if (actor === 'no_business') return { no: say('This login does not belong to a shop.', 400) }
  let who = actor.name
  if (actor.kind === 'owner') { const { data, error } = await supabaseAdmin.from('businesses').select('owner_name').eq('id', actor.businessId).maybeSingle(); if (error) console.error('[food-record] owner name not read:', error.message); who = String(data?.owner_name ?? '').trim() || 'The owner' }
  return { actor, who: { userId: actor.userId, staffId: actor.staffId, name: who } }
}

/** The shops of this business, the main one first. Empty with one shop: nobody is asked which. */
async function shops(bid: string): Promise<Array<{ id: string; name: string }>> { const s = await loadSites(bid); return s.length > 1 ? s.map(({ id, name }) => ({ id, name })) : [] }
/** Where this person usually works, so their own shop is the one that opens. */
async function homeOf(a: TeamActor): Promise<string | null> {
  if (!a.staffId) return null
  const { data, error } = await supabaseAdmin.from('staff_members').select('custom_fields').eq('id', a.staffId).eq('business_id', a.businessId).maybeSingle()
  if (error) { console.error('[food-record] usual shop not read:', error.message); return null }
  return readHr(data?.custom_fields).home_outlet
}

async function _GET(req: Request) {
  const p = await person(); if ('no' in p) return p.no
  const q = validateQuery(req, Query); if ('error' in q) return q.error
  const bid = p.actor.businessId, tz = await resolveBusinessTimezone(bid), today = businessToday(tz), to = q.params.get('to') ?? today, from = q.params.get('from') ?? addDaysYmd(today, -1)
  if (from > to || ymdDiffDays(from, to) > 366) return say('Choose up to one year, with the first day before the last.', 400)
  const [sites, home, versions, entries, shop] = await Promise.all([shops(bid), homeOf(p.actor), loadVersions(bid), readEntries(bid, from, to, tz), supabaseAdmin.from('businesses').select('name, address').eq('id', bid).maybeSingle()])
  if (shop.error) throw new Error(shop.error.message)
  return NextResponse.json({ me: { id: p.actor.userId, name: p.who.name, owner: p.actor.kind === 'owner' }, shop: { name: shop.data?.name ?? '', address: shop.data?.address ?? null }, sites, home: sites.some(s => s.id === home) ? home : null, tz, today, from, to, versions, entries }, { headers: { 'Cache-Control': 'no-store' } })
}

async function _POST(req: Request) {
  const p = await person(); if ('no' in p) return p.no
  const b = await validateBody(req, Body); if ('error' in b) return b.error
  if (b.data.me !== p.actor.userId) return say('This was written down by somebody else on this phone. It is sent when they sign in.', 409)
  const check = b.data.check as Check, { kept } = b.data
  const wrong = missing(check.kind === 'temp' ? { ...check, limit: null } : check)
  if (wrong && !(kept && /out of range/.test(wrong))) return say(wrong, 400)
  const sites = await shops(p.actor.businessId)
  if (check.site && !sites.some(s => s.id === check.site)) return say('That shop was not found.', 400)
  const no = await keepCheck(p.actor.businessId, p.who, check, !!kept, sites[0]?.id ?? null)
  return no ? say(no, 400) : NextResponse.json({ ok: true }, { status: 201 })
}

/** What to check, and how often. The owner's only. */
async function _PUT(req: Request) {
  const p = await person(); if ('no' in p) return p.no
  if (p.actor.kind !== 'owner') return say('Only the owner can change what is checked.', 403)
  const b = await validateBody(req, List); if ('error' in b) return b.error
  const sites = await shops(p.actor.businessId)
  if (b.data.site && !sites.some(s => s.id === b.data.site)) return say('That shop was not found.', 400)
  const tz = await resolveBusinessTimezone(p.actor.businessId), now = new Date().toISOString()
  return NextResponse.json({ versions: await saveList(p.actor.businessId, { ...b.data, from: businessToday(tz), at: now, by: p.who.name }) })
}
export const GET = withErrorCapture('food-record', _GET)
export const POST = withErrorCapture('food-record', _POST)
export const PUT = withErrorCapture('food-record', _PUT)
