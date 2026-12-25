export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 30
/** TEAM-3 — the owner's roster rules: people needed by hour, what the auto-built week puts first, stops, swaps that settle themselves, areas. Owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { teamGate } from '@/lib/staff/team-actor'
import { readStaffingRules, saveCover, toRules } from '@/lib/staff/cover-rules'
import { loadSites } from '@/lib/staff/sites'
import { loadTeamRules, saveTeamRules } from '@/lib/staff/team-rules'

const no = (error: string, status = 400) => NextResponse.json({ error }, { status })
async function _GET() {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const bid = g.actor.businessId
  const [rules, sites, stored, skillQ, staffQ, areaQ] = await Promise.all([
    loadTeamRules(bid), loadSites(bid), readStaffingRules(bid),
    supabaseAdmin.from('staff_skills').select('name').eq('business_id', bid).order('name'),
    supabaseAdmin.from('staff_members').select('position').eq('business_id', bid).eq('status', 'active'),
    supabaseAdmin.from('staff_areas').select('id,name,is_active').eq('business_id', bid).order('sort_order').order('name'),
  ])
  for (const q of [skillQ, staffQ, areaQ]) if (q.error) return no(q.error.message, 500)
  const jobs = new Map<string, string>(), hours = stored.rows.filter(h => !h.area_id), areas = (areaQ.data ?? []) as Array<{ id: string; name: string; is_active: boolean }>
  for (const n of [...((skillQ.data ?? []) as Array<{ name: string }>).map(x => x.name), ...((staffQ.data ?? []) as Array<{ position: string | null }>).map(x => x.position ?? '')]) if (n.trim() && !jobs.has(n.trim().toLowerCase())) jobs.set(n.trim().toLowerCase(), n.trim())
  return NextResponse.json({ rules, sites: sites.map(s => ({ id: s.id, name: s.name, cover: toRules(hours.filter(h => h.outlet_id === s.id)), by_area: areas.flatMap(a => { const r = toRules(stored.rows.filter(h => h.outlet_id === s.id && h.area_id === a.id)); return r.length ? [{ area_id: a.id, cover: r }] : [] }) })), can_area: stored.by_area, jobs: [...jobs.values()].sort(), areas: areaQ.data ?? [] })
}
const Cover = z.object({ days: z.array(z.number().int().min(0).max(6)).min(1).max(7), from: z.number().int().min(0).max(23), to: z.number().int().min(1).max(24), min: z.number().int().min(0).max(999), role: z.string().trim().max(60).nullable() })
const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('cover'), outlet_id: z.string(), /** The one area these are for. Left out = the whole shop. */ area_id: z.string().nullish(), rules: z.array(Cover).max(168) }),
  z.object({ action: z.literal('settings'), schedule_priority: z.enum(['balanced', 'lowest_cost', 'equal_hours', 'past_pattern']).optional(), block_lapsed: z.boolean().optional(), block_rest: z.boolean().optional(), block_over_38: z.boolean().optional(), block_training: z.boolean().optional(), swap_auto: z.boolean().optional(), tell_owner_late: z.boolean().optional(), swap_auto_max_cents: z.number().int().min(0).max(100_000).optional() }),
  z.object({ action: z.literal('area'), id: z.string().nullable(), name: z.string().trim().min(1).max(60), on: z.boolean() }),
])
async function _POST(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Action)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, bid = g.actor.businessId
  if (b.action === 'cover') {
    if (!(await loadSites(bid)).some(s => s.id === b.outlet_id)) return no('That site is not one of yours.', 404)
    if (b.rules.some(r => r.to <= r.from)) return no('The end time has to be after the start time.')
    if (b.area_id) {
      const a = await supabaseAdmin.from('staff_areas').select('id').eq('id', b.area_id).eq('business_id', bid).maybeSingle()
      if (a.error) return no(a.error.message, 500)
      if (!a.data) return no('That area is not one of yours.', 404)
      if (!(await readStaffingRules(bid, b.outlet_id)).by_area) return no('People needed by area cannot be kept yet.', 409)
    }
    await saveCover(bid, b.outlet_id, b.rules.map(r => ({ ...r, role: r.role || null })), b.area_id ?? null)
    return NextResponse.json({ ok: true })
  }
  if (b.action === 'settings') {
    const { action: _a, ...patch } = b
    // A standing rule changes who may work without the owner looking, so the change itself is on the record first.
    const logged = await logAuditEvent(supabaseAdmin, { businessId: bid, userId: g.actor.userId, action: 'team.roster_rules_changed', resourceType: 'team_rules', request: req, metadata: patch })
    if (logged.error) return no('This could not be recorded, so it was not done. Try again.', 500)
    return NextResponse.json({ ok: true, rules: await saveTeamRules(bid, patch) })
  }
  const w = b.id ? await supabaseAdmin.from('staff_areas').update({ name: b.name, is_active: b.on }).eq('id', b.id).eq('business_id', bid).select('id') : await supabaseAdmin.from('staff_areas').insert({ business_id: bid, name: b.name, color: '#2D5240' }).select('id')
  if (w.error) return no((w.error as { code?: string }).code === '23505' ? 'You already have an area with that name. It may be switched off below.' : w.error.message, (w.error as { code?: string }).code === '23505' ? 409 : 500)
  return w.data?.length ? NextResponse.json({ ok: true }) : no('That area is not there any more.', 404)
}
export const GET = withErrorCapture('staff/rules', _GET)
export const POST = withErrorCapture('staff/rules', _POST)
