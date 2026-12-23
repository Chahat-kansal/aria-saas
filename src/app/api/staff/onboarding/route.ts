export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/**
 * TEAM-3 — onboarding, the owner's side. Owner only. Starts someone's paperwork and gives the owner a link to send from their
 * own phone (Aria sends nothing), shows what is left, records what only the owner can check (right to work, tax declaration,
 * the checklist), and keeps the dates the Fair Work statements were given to everyone, and casuals' requests to go permanent.
 */
import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { logAuditEvent } from '@/lib/audit'
import { mutateDoc } from '@/lib/inbox/store'
import { addDaysYmd } from '@/lib/date-au'
import { teamGate } from '@/lib/staff/team-actor'
import { changePack, joinUrl, loadBusiness, loadOnboarding, loadStarters, recordStatement, startPack, todayFor } from '@/lib/staff/onboarding-store'
import { ANSWER_DAYS, casualChoice, casualStatementDue, LINK_DAYS, linkOpen, normaliseOnboarding, normaliseSettings, ownerSteps, starterSteps, type OnboardingDoc } from '@/lib/staff/onboarding'

const YMD = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const no = (error: string, status = 400) => NextResponse.json({ error }, { status })

async function _GET() {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const bid = g.actor.businessId
  const [doc, people, biz, today] = await Promise.all([loadOnboarding(bid), loadStarters(bid), loadBusiness(bid), todayFor(bid)])
  const name = (id: string) => { const p = people.find(x => x.id === id); return p ? `${p.first_name} ${p.last_name}`.trim() : null }
  const small = doc.settings.small_business
  return NextResponse.json({
    today, business: { name: biz.name, abn_set: !!biz.abn }, settings: doc.settings,
    packs: Object.values(doc.packs).filter(p => name(p.staff_member_id)).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(p => {
      const who = people.find(x => x.id === p.staff_member_id)!
      return {
        id: p.id, staff_member_id: p.staff_member_id, name: name(p.staff_member_id), first_name: who.preferred_name || who.first_name, mobile: who.mobile, email: who.personal_email, start_date: who.start_date,
        link: linkOpen(p, today) ? joinUrl(bid, p) : null, expires_on: p.expires_on, stopped: !!p.closed_at, finished: !!p.finished_at,
        steps: starterSteps(p), owner_steps: ownerSteps(p), tax_how: p.tax?.how ?? null, super_choice: p.super?.choice ?? null,
        docs: p.docs.map(d => ({ id: d.id, name: d.name, signed_at: d.signed?.at ?? null, signed_name: d.signed?.name ?? null, name_differs: !!d.signed && d.signed.name.trim().toLowerCase() !== (name(p.staff_member_id) ?? '').toLowerCase() })),
      }
    }),
    people: people.map(p => {
      const given = doc.given[p.id] ?? {}, casual = p.employment_type === 'casual'
      return {
        id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), employment_type: p.employment_type, start_date: p.start_date, fwis: given.fwis?.at(-1) ?? null, ceis: given.ceis?.at(-1) ?? null,
        casual: casual ? { ...casualStatementDue({ start_date: p.start_date, small, given: given.ceis ?? [] }, today), can_ask_from: casualChoice({ start_date: p.start_date, small }), requests: (doc.casual[p.id] ?? []).map(r => ({ ...r, answer_by: addDaysYmd(r.asked_on, ANSWER_DAYS) })) } : null,
      }
    }),
  })
}

const Settings = z.object({
  templates: z.array(z.object({ id: z.string().max(40), name: z.string().min(1).max(80), kind: z.enum(['contract', 'policy']), body: z.string().max(12000) })).max(12).optional(),
  checklist: z.array(z.string().max(120)).max(20).optional(), message: z.string().max(600).optional(), small_business: z.boolean().nullable().optional(),
  default_fund: z.object({ name: z.string().max(100), usi: z.string().max(30) }).nullable().optional(),
})
async function _PUT(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Settings)
  if ('error' in parsed) return parsed.error
  if (parsed.data.message !== undefined && !parsed.data.message.includes('{{link}}')) return no('Keep {{link}} in the message, or they will have nothing to open.')
  const { doc } = await mutateDoc<OnboardingDoc>(g.actor.businessId, 'team_onboarding', normaliseOnboarding, d => ({ doc: { ...d, settings: normaliseSettings({ ...d.settings, ...parsed.data }) } }))
  return NextResponse.json({ ok: true, settings: doc.settings })
}

const pack = { pack_id: z.string().uuid() }, person = { staff_member_id: z.string() }
const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), ...person, template_ids: z.array(z.string()).max(12), fixed_term: z.boolean().default(false), first_shift: z.string().max(600).default('') }),
  z.object({ action: z.literal('new_link'), ...pack }), z.object({ action: z.literal('stop'), ...pack }),
  z.object({ action: z.literal('work_rights'), ...pack, on: YMD }), z.object({ action: z.literal('tax_seen'), ...pack, on: YMD, tax_free_threshold: z.boolean() }),
  z.object({ action: z.literal('check'), ...pack, index: z.number().int().min(0).max(19), done: z.boolean() }),
  z.object({ action: z.literal('statement'), ...person, statement: z.enum(['fwis', 'ceis', 'ftcis']), on: YMD }),
  z.object({ action: z.literal('casual_ask'), ...person, on: YMD }),
  z.object({ action: z.literal('casual_answer'), ...person, request_id: z.string(), on: YMD, answer: z.enum(['yes', 'no']), words: z.string().trim().min(5).max(600) }),
])
async function _POST(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Action)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, bid = g.actor.businessId, today = await todayFor(bid)
  if ('on' in b && b.on > today) return no('That date has not happened yet.')
  const log = (what: string, id: string | null, extra: Record<string, unknown> = {}) => logAuditEvent(supabaseAdmin, { businessId: bid, userId: g.actor.userId, action: 'team.onboarding', resourceType: 'staff_member', resourceId: id ?? undefined, request: req, metadata: { what, ...extra } })
  const staffWrite = async (staffId: string, patch: Record<string, unknown>) => {
    const { data, error } = await supabaseAdmin.from('staff_members').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', staffId).eq('business_id', bid).select('id')
    return error ? error.message : (data ?? []).length ? null : 'That person is not on your team.'
  }

  if (b.action === 'start') {
    const logged = await log('paperwork started', b.staff_member_id)
    if (logged.error) return no('This could not be recorded, so it was not started. Try again.', 500)
    const r = await startPack(bid, b)
    return 'error' in r ? no(r.error, r.status) : NextResponse.json({ ok: true, pack_id: r.pack.id, link: joinUrl(bid, r.pack), expires_on: r.pack.expires_on })
  }
  if ('pack_id' in b) {
    const cur = (await loadOnboarding(bid)).packs[b.pack_id]
    if (!cur) return no('That paperwork was not found.', 404)
    if (b.action === 'work_rights' || b.action === 'tax_seen') {
      const logged = await log(b.action === 'work_rights' ? 'right to work sighted' : 'tax declaration received', cur.staff_member_id, { on: b.on })
      if (logged.error) return no('This could not be recorded, so it was not saved. Try again.', 500)
      const err = await staffWrite(cur.staff_member_id, b.action === 'work_rights' ? { right_to_work_verified: true, right_to_work_verified_date: b.on } : { tax_free_threshold: b.tax_free_threshold })
      if (err) return no(err, 500)
    }
    const r = await changePack(bid, b.pack_id, p => {
      if (b.action === 'new_link') return { ...p, v: p.v + 1, closed_at: null, expires_on: addDaysYmd(today, LINK_DAYS) }
      if (b.action === 'stop') return { ...p, v: p.v + 1, closed_at: new Date().toISOString() }
      if (b.action === 'work_rights') return { ...p, work_rights_on: b.on }
      if (b.action === 'tax_seen') return { ...p, tax_seen_on: b.on }
      if (!p.checklist[b.index]) return 'That line is no longer on the list.'
      return { ...p, checklist: p.checklist.map((c, i) => (i === b.index ? { ...c, done_on: b.done ? today : null } : c)) }
    })
    return 'error' in r ? no(r.error, r.status) : NextResponse.json({ ok: true, link: linkOpen(r.pack, today) ? joinUrl(bid, r.pack) : null })
  }
  const who = (await loadStarters(bid)).find(p => p.id === b.staff_member_id)
  if (!who) return no('That person is not on your team.', 404)
  if (b.action === 'statement') { await recordStatement(bid, who.id, b.statement, b.on); return NextResponse.json({ ok: true }) }
  if (who.employment_type !== 'casual') return no(`${who.first_name} is not on your books as a casual.`)
  const { result } = await mutateDoc<OnboardingDoc, string>(bid, 'team_onboarding', normaliseOnboarding, d => {
    const list = d.casual[who.id] ?? []
    if (b.action === 'casual_ask') return list.some(r => !r.answered_on) ? { doc: d, result: `${who.first_name} already has a request waiting for your answer.` } : { doc: { ...d, casual: { ...d.casual, [who.id]: [...list, { id: randomUUID(), asked_on: b.on, answered_on: null, answer: null, words: '' }] } }, result: '' }
    const r = list.find(x => x.id === b.request_id)
    if (!r || r.answered_on) return { doc: d, result: 'That request has already been answered.' }
    if (b.on < r.asked_on) return { doc: d, result: 'The answer cannot be dated before the request.' }
    return { doc: { ...d, casual: { ...d.casual, [who.id]: list.map(x => (x.id === r.id ? { ...x, answered_on: b.on, answer: b.answer, words: b.words } : x)) } }, result: '' }
  })
  if (result) return no(result, 409)
  await log(b.action === 'casual_ask' ? 'casual asked to become permanent' : `casual request answered ${b.answer}`, who.id, { on: b.on })
  return NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/onboarding', _GET)
export const PUT = withErrorCapture('staff/onboarding', _PUT)
export const POST = withErrorCapture('staff/onboarding', _POST)
