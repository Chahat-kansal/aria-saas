export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — the owner's side of the handbook: pages, who has read them, and papers asked for. Owner only. */
import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { DOC_TYPES } from '@/lib/staff/doc-types'
import { askLabel, editPage, hasGap, hasRead, isBrought, MOST_PAGES, MOST_WORDS, readEarlier } from '@/lib/staff/handbook'
import { changeHandbook, loadHandbook, print } from '@/lib/staff/handbook-store'
import { loadOnboarding } from '@/lib/staff/onboarding-store'
import { questionDone, waitingQuestions } from '@/lib/staff/how-to-store'
import { loadTeam } from '@/lib/staff/people-store'
import { syncNotices } from '@/lib/staff/notices-store'
import { loadStaffDocs } from '@/lib/staff/staff-docs'
import { teamGate } from '@/lib/staff/team-actor'

const no = (error: string, status = 400) => NextResponse.json({ error }, { status })
/** Who is asked to read: everyone working, but not the owner's own staff record. `login` = they have the staff app. */
async function readersOf(bid: string, ownerId: string): Promise<Map<string, { login: boolean }>> {
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,user_id,portal_enabled,status').eq('business_id', bid)
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return new Map(((data ?? []) as Array<{ id: string; user_id: string | null; portal_enabled: boolean | null; status: string | null }>).filter(p => p.status === 'active' && p.user_id !== ownerId).map(p => [p.id, { login: !!p.user_id && p.portal_enabled === true }]))
}
async function _GET() {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const bid = g.actor.businessId, [h, team, docs, readers, starters] = await Promise.all([loadHandbook(bid), loadTeam(bid), loadStaffDocs(bid), readersOf(bid, g.actor.userId), loadOnboarding(bid)]), now = team.filter(p => p.status === 'active'), ask = now.filter(p => readers.has(p.id))
  return NextResponse.json({
    // M217 — what staff asked and nobody has written down.
    questions: (await waitingQuestions(bid)).map(x => ({ id: x.id, q: x.q, name: x.name, at: x.at })),
    types: DOC_TYPES, people: now.map(p => ({ id: p.id, name: p.name })),
    pages: h.pages.map(p => ({ ...p, read: ask.filter(x => hasRead(h, p, x.id)).map(x => ({ name: x.name, at: h.read[p.id][x.id].at, earlier: readEarlier(h, p, x.id) })), waiting: ask.filter(x => !hasRead(h, p, x.id)).map(x => x.name), no_login: ask.filter(x => !hasRead(h, p, x.id) && !readers.get(x.id)!.login).map(x => x.name) })),
    // House rules already written for new starters, to start a page from.
    drafts: starters.settings.templates.filter(t => t.kind === 'policy').map(t => ({ name: t.name, body: t.body })),
    asks: h.asks.filter(a => !a.cancelled && now.some(p => p.id === a.staff_id)).map(a => ({ id: a.id, name: now.find(p => p.id === a.staff_id)!.name, what: askLabel(a), asked_at: a.asked_at, brought: isBrought(a, docs) })).reverse(),
  })
}
const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('page'), id: z.string().nullable(), title: z.string().trim().min(2).max(120), body: z.string().trim().min(2).max(MOST_WORDS), must_read: z.boolean(), on: z.boolean(), again: z.boolean() }),
  z.object({ action: z.literal('ask'), staff_ids: z.array(z.string()).min(1).max(100), type: z.string(), name: z.string().trim().max(120) }),
  z.object({ action: z.literal('cancel_ask'), id: z.string() }),
  z.object({ action: z.literal('question_done'), id: z.string() }),
])
async function _POST(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Action)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, bid = g.actor.businessId, now = new Date().toISOString()
  if (b.action === 'question_done') { await questionDone(bid, b.id); return NextResponse.json({ ok: true }) }
  if (b.action === 'page' && (hasGap(b.title) || hasGap(b.body))) return no('There is a gap to fill in, shown in double brackets. Write the real words there.')
  let pageId: string | null = b.action === 'page' ? b.id : null
  if (b.action === 'ask') {
    if (!(b.type in DOC_TYPES)) return no('Pick what you need from them.')
    if (b.type === 'other' && !b.name) return no('Say what the paper is called.')
    const mine = new Set((await loadTeam(bid)).filter(p => p.status === 'active').map(p => p.id))
    if (b.staff_ids.some(id => !mine.has(id))) return no('That person is not on your team.', 404)
  }
  const err = await changeHandbook(bid, h => {
    if (b.action === 'page') {
      const was = b.id ? h.pages.find(p => p.id === b.id) : null
      if (b.id && !was) return 'That page is no longer there.'
      if (!was && h.pages.length >= MOST_PAGES) return `The handbook holds ${MOST_PAGES} pages. Switch one off or use one again.`
      const next = { title: b.title, body: b.body, must_read: b.must_read, on: b.on }, page = was ? editPage(was, next, b.again, now, print) : { id: randomUUID(), ...next, v: 1, hash: print(b.title, b.body), past: [], updated_at: now }
      pageId = page.id
      return { ...h, pages: was ? h.pages.map(p => (p === was ? page : p)) : [...h.pages, page] }
    }
    if (b.action === 'ask') return { ...h, asks: [...h.asks.map(a => (b.staff_ids.includes(a.staff_id) && a.type === b.type && a.name === b.name ? { ...a, cancelled: true } : a)), ...b.staff_ids.map(staff_id => ({ id: randomUUID(), staff_id, type: b.type, name: b.type === 'other' ? b.name : '', asked_at: now, cancelled: false }))].slice(-500) }
    return h.asks.some(a => a.id === b.id) ? { ...h, asks: h.asks.map(a => (a.id === b.id ? { ...a, cancelled: true } : a)) } : 'That request is no longer there.'
  })
  if (err) return no(err, 409)
  if (b.action === 'page') { const l = await logAuditEvent(supabaseAdmin, { businessId: bid, userId: g.actor.userId, action: 'team.handbook', resourceType: 'handbook_page', resourceId: pageId ?? undefined, request: req, metadata: { on: b.on, must_read: b.must_read, asked_again: b.again } }); if (l.error) console.error('[staff/handbook] not logged:', l.error) }
  if (b.action !== 'cancel_ask') try { await syncNotices(bid) } catch (e) { console.error('[staff/handbook] notice sync failed:', e instanceof Error ? e.message : String(e)) }
  return NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/handbook', _GET)
export const POST = withErrorCapture('staff/handbook', _POST)
