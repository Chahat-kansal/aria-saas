export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { getBid } from '@/lib/auth/get-bid'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { openShiftRows } from '@/lib/staff/shift-requests-store'
import { z } from 'zod'
import { validateBody, validateQuery, zNumeric } from '@/lib/api/validate'

// TEAM-1 — shifts with nobody on them yet. Staff who are free see them in the app and ask; the owner says yes.
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()
const OpenBody = z.object({ date: z.string(), start: z.string(), end: z.string(), break_minutes: zNumeric.nullish(), role: z.string().nullish(), notes: z.string().nullish(), people: zNumeric.nullish() }).passthrough()
const HM = /^([01]\d|2[0-3]):[0-5]\d$/

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })
  const parsed = await validateBody(req, OpenBody)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, people = Math.round(Number(b.people ?? 1))
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !HM.test(b.start) || !HM.test(b.end) || b.start === b.end) return NextResponse.json({ error: 'Pick a day, a start and a finish.' }, { status: 400 })
  if (!(people >= 1 && people <= 10)) return NextResponse.json({ error: 'Between 1 and 10 people.' }, { status: 400 })
  const row = { date: b.date, start: b.start, end: b.end, break_minutes: Math.max(0, Math.min(180, Number(b.break_minutes) || 0)), role: b.role?.trim().slice(0, 60) || null, notes: b.notes?.trim().slice(0, 200) || null }
  const r = await openShiftRows(bid, Array.from({ length: people }, () => row))
  return r.ok ? NextResponse.json({ ok: true, ids: r.ids }, { status: 201 }) : NextResponse.json({ error: r.error }, { status: r.status })
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const id = qp.params.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const { data, error } = await supabaseAdmin.from('staff_shifts').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', id).eq('business_id', bid).eq('status', 'open').select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return data?.length ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'That open shift has already been filled or removed.' }, { status: 404 })
}

export const POST = withErrorCapture('staff/open-shifts', _POST)
export const DELETE = withErrorCapture('staff/open-shifts', _DELETE)
