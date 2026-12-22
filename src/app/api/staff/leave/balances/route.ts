export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { getBid } from '@/lib/auth/get-bid'
import { loadLeaveBalances, setLeaveBalance } from '@/lib/staff/leave-balance'
import { z } from 'zod'
import { validateBody, zId, zNumeric } from '@/lib/api/validate'

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bid = new URL(req.url).searchParams.get('business_id')
  if (!bid) return NextResponse.json({ balances: [] })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', bid).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // TEAM-1 — reading this used to invent 20 + 10 days for everyone not casual. A balance exists only once the owner sets one.
  const { data: members, error: membersErr } = await supabaseAdmin
    .from('staff_members')
    .select('id, first_name, last_name, employment_type')
    .eq('business_id', bid)
    .eq('status', 'active')
    .order('first_name')
  if (membersErr) return NextResponse.json({ error: membersErr.message }, { status: 500 })
  const people = (members ?? []) as Array<{ id: string; first_name: string; last_name: string; employment_type: string | null }>
  const rows = await loadLeaveBalances(bid)
  const nameOf = (id: string) => { const m = people.find(p => p.id === id); return m ? `${m.first_name} ${m.last_name}`.trim() : null }
  return NextResponse.json({
    balances: rows.map(b => ({ ...b, staff_name: nameOf(b.staff_member_id) })),
    not_set: people.filter(p => p.employment_type !== 'casual' && !rows.some(b => b.staff_member_id === p.id)).map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name}`.trim() })),
    team: people.map(p => ({ id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), casual: p.employment_type === 'casual' })),
  })
}

const BalanceBody = z.object({ staff_member_id: zId.nullish(), leave_type: z.enum(['annual', 'sick']), days: zNumeric }).passthrough()

async function _PUT(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })
  const parsed = await validateBody(req, BalanceBody)
  if ('error' in parsed) return parsed.error
  const { staff_member_id, leave_type, days } = parsed.data, value = Number(days)
  if (!staff_member_id || !Number.isFinite(value) || String(days).trim() === '' || value < -20 || value > 400) return NextResponse.json({ error: 'Enter the balance in days, for example 12.5' }, { status: 400 })
  const { data: member, error: memberErr } = await supabaseAdmin.from('staff_members').select('id').eq('id', staff_member_id).eq('business_id', bid).maybeSingle()
  if (memberErr) return NextResponse.json({ error: memberErr.message }, { status: 500 })
  if (!member) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })
  const r = await setLeaveBalance(bid, String(staff_member_id), leave_type, value)
  return r.error ? NextResponse.json({ error: r.error }, { status: 500 }) : NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/leave/balances', _GET)
export const PUT = withErrorCapture('staff/leave/balances', _PUT)
