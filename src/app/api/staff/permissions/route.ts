export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/**
 * TEAM-3 — what the owner lets each person do. Five switches, each OFF until the owner turns it on, each taken back in one
 * tap. Only the business owner reads or changes this. Every change, and every time a manager uses one, is in audit_logs.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { logAuditEvent } from '@/lib/audit'
import { teamGate } from '@/lib/staff/team-actor'
import { PERMISSIONS, PERMISSION_WORDS, patchHr, readHr } from '@/lib/staff/person-hr'

async function _GET() {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const bid = g.actor.businessId
  const [staffQ, logQ] = await Promise.all([
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,position,user_id,portal_enabled,custom_fields,status').eq('business_id', bid).in('status', ['active', 'probation', 'on_leave']).order('first_name'),
    supabaseAdmin.from('audit_logs').select('id,action,created_at,resource_id,metadata').eq('business_id', bid).in('action', ['team.permission_used', 'team.permission_changed']).order('created_at', { ascending: false }).limit(60),
  ])
  if (staffQ.error) return NextResponse.json({ error: staffQ.error.message }, { status: 500 })
  if (logQ.error) return NextResponse.json({ error: logQ.error.message }, { status: 500 })
  const people = ((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string; position: string | null; user_id: string | null; portal_enabled: boolean | null; custom_fields: unknown }>).map(p => ({
    id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), position: p.position, has_login: !!p.user_id && !!p.portal_enabled, permissions: readHr(p.custom_fields).permissions,
  }))
  const log = ((logQ.data ?? []) as Array<{ id: string; action: string; created_at: string; metadata: Record<string, unknown> | null }>).map(l => {
    const m = l.metadata ?? {}
    return l.action === 'team.permission_changed'
      ? { id: l.id, at: l.created_at, who: 'You', what: `${m.on ? 'Let' : 'Stopped letting'} ${String(m.staff_name ?? 'someone')} ${String(PERMISSION_WORDS[m.permission as keyof typeof PERMISSION_WORDS] ?? m.permission).toLowerCase()}` }
      : { id: l.id, at: l.created_at, who: String(m.by_name ?? 'A manager'), what: String(m.what ?? PERMISSION_WORDS[m.permission as keyof typeof PERMISSION_WORDS] ?? 'used a permission') }
  })
  return NextResponse.json({ people, log, permissions: PERMISSIONS.map(p => ({ id: p, label: PERMISSION_WORDS[p] })) })
}

const Body = z.object({ staff_member_id: z.string(), permission: z.enum(PERMISSIONS), on: z.boolean() })

async function _PUT(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const { staff_member_id, permission, on } = parsed.data, bid = g.actor.businessId
  const { data: p, error } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name,custom_fields').eq('id', staff_member_id).eq('business_id', bid).limit(1).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!p) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })
  const person = p as { id: string; first_name: string; last_name: string; custom_fields: unknown }
  const cur = readHr(person.custom_fields).permissions, next = on ? [...new Set([...cur, permission])] : cur.filter(x => x !== permission)
  // The change is recorded before it is made: a switch nobody can see the history of is not a control.
  const logged = await logAuditEvent(supabaseAdmin, { businessId: bid, userId: g.actor.userId, action: 'team.permission_changed', resourceType: 'staff_members', resourceId: person.id, request: req, metadata: { permission, on, staff_name: `${person.first_name} ${person.last_name}`.trim() } })
  if (logged.error) return NextResponse.json({ error: 'This could not be recorded, so it was not changed. Try again.' }, { status: 500 })
  const r = await patchHr(bid, person.id, { permissions: next })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true, permissions: r.hr.permissions })
}

export const GET = withErrorCapture('staff/permissions', _GET)
export const PUT = withErrorCapture('staff/permissions', _PUT)
