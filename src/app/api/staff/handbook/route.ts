export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — the owner's side of the handbook: pages, who has read them, and papers asked for. Owner only. */
import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { DOC_TYPES } from '@/lib/staff/doc-types'
import { askLabel, hasRead, isBrought, MOST_PAGES, MOST_WORDS } from '@/lib/staff/handbook'
import { changeHandbook, loadHandbook } from '@/lib/staff/handbook-store'
import { loadTeam } from '@/lib/staff/people-store'
import { syncNotices } from '@/lib/staff/notices-store'
import { loadStaffDocs } from '@/lib/staff/staff-docs'
import { teamGate } from '@/lib/staff/team-actor'

const no = (error: string, status = 400) => NextResponse.json({ error }, { status })
async function _GET() {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const bid = g.actor.businessId, [h, team, docs] = await Promise.all([loadHandbook(bid), loadTeam(bid), loadStaffDocs(bid)]), now = team.filter(p => p.status === 'active')
  return NextResponse.json({
    types: DOC_TYPES, people: now.map(p => ({ id: p.id, name: p.name })),
    pages: h.pages.map(p => ({ ...p, read: now.filter(x => hasRead(h, p, x.id)).map(x => ({ name: x.name, at: h.read[p.id][x.id].at })), waiting: now.filter(x => !hasRead(h, p, x.id)).map(x => x.name) })),
    asks: h.asks.filter(a => !a.cancelled && now.some(p => p.id === a.staff_id)).map(a => ({ id: a.id, name: now.find(p => p.id === a.staff_id)!.name, what: askLabel(a), asked_at: a.asked_at, brought: isBrought(a, docs) })).reverse(),
  })
}
const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('page'), id: z.string().nullable(), title: z.string().trim().min(2).max(120), body: z.string().trim().min(2).max(MOST_WORDS), must_read: z.boolean(), on: z.boolean(), again: z.boolean() }),
  z.object({ action: z.literal('ask'), staff_ids: z.array(z.string()).min(1).max(100), type: z.string(), name: z.string().trim().max(120) }),
  z.object({ action: z.literal('cancel_ask'), id: z.string() }),
])
async function _POST(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Action)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, bid = g.actor.businessId, now = new Date().toISOString()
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
      const moved = !was || was.body !== b.body || was.title !== b.title, again = !!was && moved && b.again
      const page = { id: was?.id ?? randomUUID(), title: b.title, body: b.body, must_read: b.must_read, on: b.on, v: was ? was.v + (again ? 1 : 0) : 1, updated_at: moved || (b.on && !was?.on) || (b.must_read && !was?.must_read) ? now : was!.updated_at }
      return { ...h, pages: was ? h.pages.map(p => (p === was ? page : p)) : [...h.pages, page] }
    }
    if (b.action === 'ask') return { ...h, asks: [...h.asks.map(a => (b.staff_ids.includes(a.staff_id) && a.type === b.type && a.name === b.name ? { ...a, cancelled: true } : a)), ...b.staff_ids.map(staff_id => ({ id: randomUUID(), staff_id, type: b.type, name: b.type === 'other' ? b.name : '', asked_at: now, cancelled: false }))].slice(-500) }
    return h.asks.some(a => a.id === b.id) ? { ...h, asks: h.asks.map(a => (a.id === b.id ? { ...a, cancelled: true } : a)) } : 'That request is no longer there.'
  })
  if (err) return no(err, 409)
  if (b.action !== 'cancel_ask') try { await syncNotices(bid) } catch (e) { console.error('[staff/handbook] notice sync failed:', e instanceof Error ? e.message : String(e)) }
  return NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/handbook', _GET)
export const POST = withErrorCapture('staff/handbook', _POST)
