export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { hasAgreed, noticeWords, photosOf, RADIUS_MAX, RADIUS_MIN } from '@/lib/staff/clock-checks'
import { requireOwner } from '@/lib/staff/owner-only'
import { readTeamSettings, saveClockSettings } from '@/lib/staff/team-settings'
import { loadCheckedDays } from '@/lib/staff/timesheet-check-load'
import { venueToday } from '@/lib/staff/schedule-week'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'

/**
 * TEAM-2 — the owner's staff app set-up: clock checks, tablets, and the questions the clock records raise.
 * GET    settings, the notice staff will read, tablets, who has a tablet PIN and who has agreed, and two weeks of clock
 *        lines worth a look (offline, far from the venue, two people on one phone). `?photo=<path>` opens one clock photo
 *        through a one-minute link.
 * PATCH  switch the location check or the photo on or off, set the venue point and the distance.
 */
const Query = z.object({ photo: z.string().max(300).optional() }).passthrough()
const Patch = z.object({
  location: z.boolean().nullish(), photo: z.boolean().nullish(), radius_m: z.number().min(RADIUS_MIN).max(RADIUS_MAX).nullish(),
  lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(),
}).passthrough()
const CLOCK_KINDS = ['offline', 'far_away', 'no_location', 'no_photo', 'buddy', 'rule', 'answer']

async function _GET(req: Request) {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const photo = qp.params.get('photo')
  if (photo) {
    // Only this venue's own clock photos, whatever path is asked for.
    if (!photo.startsWith(`clock-photos/${o.business_id}/`) || photo.includes('..')) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const { data, error } = await supabaseAdmin.storage.from('aria-files').createSignedUrl(photo, 60)
    return error || !data?.signedUrl ? NextResponse.json({ error: 'That photo could not be opened.' }, { status: 404 }) : NextResponse.json({ url: data.signedUrl })
  }
  const tz = await resolveBusinessTimezone(o.business_id), today = venueToday(tz), from = addDaysYmd(today, -14)
  const [s, staffQ, checked, sheetQ] = await Promise.all([
    readTeamSettings(o.business_id),
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,user_id,portal_enabled,custom_fields').eq('business_id', o.business_id).eq('status', 'active').order('first_name'),
    loadCheckedDays(o.business_id, from, today),
    allRows(supabaseAdmin.from('pos_timesheets').select('id,staff_name,clock_in,allowances').eq('business_id', o.business_id).gte('clock_in', new Date(Date.now() - 14 * 86_400_000).toISOString()).order('clock_in', { ascending: false }).order('id')),
  ])
  if (staffQ.error) return NextResponse.json({ error: staffQ.error.message }, { status: 500 })
  if (sheetQ.error) return NextResponse.json({ error: sheetQ.error.message }, { status: 500 })
  const on = s.clock.location || s.clock.photo
  return NextResponse.json({
    clock: s.clock, notice: on ? noticeWords(s.clock) : null, timezone: tz,
    kiosks: s.kiosks.filter(k => !k.revoked_at).map(k => ({ id: k.id, name: k.name, created_at: k.created_at })),
    people: ((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string | null; preferred_name: string | null; user_id: string | null; portal_enabled: boolean | null; custom_fields: unknown }>).map(p => {
      const c = (p.custom_fields ?? {}) as { kiosk_pin?: { hash?: string }; clock_consent?: unknown }
      return { id: p.id, name: `${p.preferred_name || p.first_name} ${p.last_name ?? ''}`.trim(), has_login: !!p.user_id && p.portal_enabled === true, has_pin: !!c.kiosk_pin?.hash, agreed: on ? hasAgreed(c.clock_consent, s.clock) : null }
    }),
    questions: checked.sheets.flatMap(k => k.issues.filter(i => CLOCK_KINDS.includes(i.kind)).map(i => ({ sheet_id: k.id, name: k.name, date: k.date, kind: i.kind, text: i.text }))).reverse().slice(0, 40),
    photos: ((sheetQ.data ?? []) as Array<{ id: string; staff_name: string; clock_in: string; allowances: unknown }>).flatMap(r => photosOf(r.allowances).map(p => ({ ...p, name: r.staff_name }))).slice(0, 40),
  })
}

async function _PATCH(req: Request) {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  const parsed = await validateBody(req, Patch)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, patch: Parameters<typeof saveClockSettings>[1] = {}
  if (typeof b.location === 'boolean') patch.location = b.location
  if (typeof b.photo === 'boolean') patch.photo = b.photo
  if (typeof b.radius_m === 'number') patch.radius_m = b.radius_m
  if (typeof b.lat === 'number' && typeof b.lng === 'number') { patch.lat = b.lat; patch.lng = b.lng }
  const cur = await readTeamSettings(o.business_id)
  const point = patch.lat !== undefined ? true : cur.clock.lat !== null
  if (patch.location === true && !point) return NextResponse.json({ error: 'Set where the venue is first: stand inside and tap "Use where I am now".' }, { status: 400 })
  const next = await saveClockSettings(o.business_id, patch)
  return NextResponse.json({ ok: true, clock: next.clock })
}

export const GET = withErrorCapture('staff/app-settings', _GET)
export const PATCH = withErrorCapture('staff/app-settings', _PATCH)
