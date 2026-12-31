export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { rateLimit, tooManyRequests, clientIp } from '@/lib/security/rate-limit'
import { requireTurnstile } from '@/lib/security/turnstile'
import { fmtDateInTz } from '@/components/booking/tokens'
import { dayAvailability, tableFor } from '@/lib/booking/availability'
import { addExtraToBooking } from '@/lib/booking/booking-extra-store'
import { z } from 'zod'
import { validateBody, zId, zNumeric, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ slug: z.string().optional(), token: z.string().optional() }).passthrough()

// M21 B6 — the live booking page (POST) and the manage / cancel pages (PATCH). The handler keeps
// its own 'required' 400; Turnstile and the rate limit are unchanged and still run first.
const PublicBookingBody = z.object({
  business_id: zId.nullish(), service_id: zId.nullish(), customer_name: z.string().nullish(),
  customer_email: z.string().nullish(), customer_phone: zId.nullish(), booking_date: z.string().nullish(),
  booking_time: z.string().nullish(), notes: z.string().nullish(), party_size: zNumeric.nullish(),
  table_id: zId.nullish(), seating_area: z.string().nullish(), turnstile_token: z.string().nullish(),
  extra_product_id: zId.nullish(), // STEAL-1 P3 — the optional extra the guest ticked
  action: z.string().nullish(), cancellation_reason: z.string().nullish(),
}).passthrough()

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.ariaos.site'

/**
 * What the guest holding the link may see. These routes returned the whole row, which also carries the
 * venue's private notes about the guest (aria_notes), the no-show score and payment ids.
 */
const GUEST_FIELDS = ['id', 'business_id', 'service_id', 'status', 'customer_name', 'booking_date', 'booking_time', 'duration_minutes', 'party_size', 'notes', 'booking_token', 'booking_services', 'businesses'] as const
function publicBooking(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of GUEST_FIELDS) if (k in row) out[k] = row[k]
  out.booking_date = row.booking_date ? String(row.booking_date).slice(0, 10) : row.booking_date
  return out
}

/** The guest types their own name into an email sent from our domain, so it goes in as text, not HTML. */
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')

/** true only when the mail service accepted it, so the page never says "sent" for a mail that was not. */
async function sendResendEmail(to: string, subject: string, html: string, businessName?: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY
  if (!key) return false
  const from = `${businessName ?? 'Bookings'} <bookings@${process.env.RESEND_FROM_DOMAIN ?? 'ariaos.site'}>`
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, subject, html }),
    })
    if (!res.ok) console.error('[bookings/public] email refused:', res.status)
    return res.ok
  } catch (e) { console.error('[bookings/public] email failed:', (e as Error).message); return false }
}

async function sendConfirmationEmail(opts: {
  to: string; customerName: string; businessName: string
  bookingDate: string; bookingTime: string | null; timezone: string
  slug: string | null; token: string
}): Promise<boolean> {
  const manageUrl = opts.slug ? APP_URL + '/book/' + opts.slug + '/manage?token=' + opts.token : null
  const cancelUrl = APP_URL + '/book/cancel/' + opts.token
  // BOOKINGS-POLISH-1 — the same fmtDateInTz used by the booking flow and manage/cancel pages, so
  // the weekday shown in the email can never disagree with what the customer saw on-screen.
  const dateLabel = fmtDateInTz(opts.bookingDate, opts.timezone)
  return sendResendEmail(
    opts.to,
    'Booking confirmed — ' + opts.businessName,
    '<p>Hi ' + esc(opts.customerName) + ',</p><p>Your booking at <strong>' + esc(opts.businessName) + '</strong> is confirmed.</p><p>📅 ' + dateLabel + (opts.bookingTime ? ' at ' + opts.bookingTime : '') + '</p>' + (manageUrl ? '<p><a href="' + manageUrl + '">Reschedule your booking</a></p>' : '') + '<p><a href="' + cancelUrl + '">Cancel your booking</a></p><p>See you soon!</p>',
    opts.businessName
  )
}

async function sendCancellationEmail(to: string, customerName: string, businessName: string, bookingDate: string, timezone: string) {
  const dateLabel = fmtDateInTz(bookingDate, timezone)
  await sendResendEmail(
    to,
    'Booking cancelled — ' + businessName,
    '<p>Hi ' + esc(customerName) + ',</p><p>Your booking at <strong>' + esc(businessName) + '</strong> on ' + dateLabel + ' has been cancelled.</p><p>We hope to see you again soon!</p>',
    businessName
  )
}

export async function GET(req: Request) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const slug = searchParams.get('slug')
  const token = searchParams.get('token')

  if (token) {
    const { data } = await supabaseAdmin
      .from('bookings')
      .select('*,booking_services(name,duration_minutes,color,price),businesses(name,booking_link_slug,timezone)')
      .eq('booking_token', token)
      .maybeSingle()
    if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const cleaned = publicBooking(data)
    return NextResponse.json({ booking: cleaned })
  }

  if (slug) {
    // BOOKINGS-CX-BUILD-1 — the standalone /book/[slug] route param is booking_link_slug; the
    // [slug]/ CX app's own param matches businesses.slug instead. One shared component mounts in
    // both places, so this lookup tries both fields rather than assuming they're the same string
    // (they happen to match for Sip, but nothing guarantees that for every business).
    const bizSelect = 'id,name,industry,industry_subtype,booking_link_slug,bookings_enabled,booking_table_mode,timezone,logo_url'
    let { data: biz } = await supabaseAdmin
      .from('businesses')
      .select(bizSelect)
      .eq('booking_link_slug', slug)
      .eq('is_active', true)
      .eq('bookings_enabled', true)
      .maybeSingle()
    if (!biz) {
      const bySlug = await supabaseAdmin
        .from('businesses')
        .select(bizSelect)
        .eq('slug', slug)
        .eq('is_active', true)
        .eq('bookings_enabled', true)
        .maybeSingle()
      biz = bySlug.data
    }
    if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const { data: services } = await supabaseAdmin
      .from('booking_services')
      .select('id,name,duration_minutes,price,color,description,max_party_size')
      .eq('business_id', (biz as { id: string }).id)
      .eq('is_active', true)
      .order('name')
    return NextResponse.json({ business: biz, services: services ?? [] })
  }

  return NextResponse.json({ error: 'slug or token required' }, { status: 400 })
}

export async function POST(req: Request) {
  const bodyParse = await validateBody(req, PublicBookingBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as Record<string, unknown>
  const { business_id, service_id, customer_name, customer_email, customer_phone, booking_date, booking_time, notes, party_size, table_id, seating_area } = body
  if (!business_id || !booking_date || !customer_name) {
    return NextResponse.json({ error: 'business_id, booking_date, customer_name required' }, { status: 400 })
  }

  // BOOKINGS-PUBLIC-PROTECT-1 — this is the route the live booking page (src/app/book/[slug]/
  // page.tsx) actually calls. SECURITY-P1 had shipped this exact rate-limit + Turnstile pattern
  // onto a sibling route (src/app/api/public/bookings/[business_id]/route.ts) that turned out to
  // have zero live callers — this route, the real one, had neither. Reusing the sibling's proven
  // helpers, not a second implementation.
  const ip = clientIp(req)
  const rl = await rateLimit(`public-booking:${ip}:${business_id}`, 5, 900)
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)

  const turnstileDenied = await requireTurnstile(body.turnstile_token as string | undefined, ip)
  if (turnstileDenied) return turnstileDenied

  const { data: biz } = await supabaseAdmin
    .from('businesses')
    .select('id,name,slug,booking_link_slug,timezone')
    .eq('id', business_id as string)
    .eq('is_active', true)
    .eq('bookings_enabled', true)
    .maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  // EXTERNAL-1 — checked against the same list of times the page shows: not in the past, not on a day the
  // venue is closed, not a time that is taken. The browser's word was accepted for all three before.
  const party = Math.floor(Number(party_size) || 1)
  if (party < 1 || party > 50) return NextResponse.json({ error: 'Please choose how many people are coming.' }, { status: 400 })
  if (!booking_time) return NextResponse.json({ error: 'Please choose a time.' }, { status: 400 })
  const time = String(booking_time).slice(0, 5)
  const day = await dayAvailability({ businessId: business_id as string, date: String(booking_date), serviceId: (service_id as string) || null, partySize: party })
  if (!day.ok) return NextResponse.json({ error: day.error }, { status: day.status })
  if (!day.open) return NextResponse.json({ error: 'The venue is not taking bookings on that day. Please choose another date.' }, { status: 409 })
  if (!day.times.some(t => t.time === time && t.available)) return NextResponse.json({ error: 'That time is not available. Please choose another one.' }, { status: 409 })
  const duration_minutes = day.duration

  // FLOOR-1 — atomic table assignment + insert in one Postgres function (same discipline as the
  // sale-path atomics: row-locks candidate tables FOR UPDATE SKIP LOCKED so two concurrent
  // confirms for the last fitting table can't both win it). Businesses with zero pos_tables rows
  // configured get byte-identical behaviour to before this migration — see the function body.
  const { data: rpcData, error: rpcError } = await supabaseAdmin.rpc('confirm_booking_atomic', {
    p_business_id: business_id,
    p_service_id: service_id || null,
    p_customer_name: customer_name,
    p_customer_email: customer_email || null,
    p_customer_phone: customer_phone || null,
    p_booking_date: booking_date,
    p_booking_time: booking_time || null,
    p_duration_minutes: duration_minutes,
    p_party_size: party,
    p_notes: notes || null,
    p_source: 'public_form',
    p_table_id: table_id || null,
    p_seating_area: seating_area || null,
  })

  if (rpcError) return NextResponse.json({ error: rpcError.message }, { status: 500 })
  if (!rpcData) return NextResponse.json({ error: 'That time was just taken — please choose another slot.' }, { status: 409 })
  const data = rpcData

  // STEAL-1 P3 — only after the booking is safely confirmed, and never able to undo it.
  const extra_added = body.extra_product_id
    ? await addExtraToBooking(business_id as string, String(data.id), String(body.extra_product_id)) : undefined

  // Owner-facing audit trail — never surfaced to the public caller.
  void supabaseAdmin.from('activity_log').insert({
    business_id, action_type: 'public_booking_created',
    description: '[bookings/public] public booking form submission',
    metadata: { booking_id: data.id, booking_date, service_id: service_id || null },
    created_at: new Date().toISOString(),
  }).then(({ error: logErr }) => { if (logErr) console.error('[non-fatal] activity_log insert failed', logErr) })

  const b = biz as { name: string; slug: string; booking_link_slug: string | null; timezone: string | null }
  const cleaned = publicBooking(data)

  let email_sent: boolean | undefined
  if (customer_email && data.booking_token) {
    email_sent = await sendConfirmationEmail({
      to: customer_email as string, customerName: customer_name as string,
      businessName: b.name, bookingDate: String(booking_date),
      bookingTime: booking_time as string | null, timezone: b.timezone || 'Australia/Sydney',
      slug: b.booking_link_slug ?? b.slug, token: data.booking_token as string,
    })
  }

  return NextResponse.json({ booking: cleaned, ...(email_sent !== undefined ? { email_sent } : {}), ...(extra_added !== undefined ? { extra_added } : {}) })
}

export async function PATCH(req: Request) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const token = searchParams.get('token')
  if (!token) return NextResponse.json({ error: 'token required' }, { status: 400 })

  const { data: existing } = await supabaseAdmin
    .from('bookings')
    .select('id,status,booking_time,booking_date,business_id,service_id,table_id,party_size,customer_email,customer_name,businesses(name,booking_link_slug,timezone)')
    .eq('booking_token', token)
    .maybeSingle()
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const ex = existing as unknown as { id: string; status: string; booking_time: string | null; booking_date: string | null; business_id: string; service_id: string | null; table_id: string | null; party_size: number | null; customer_email: string | null; customer_name: string; businesses: { name: string; booking_link_slug: string | null; timezone: string | null } | null }
  if (ex.status === 'cancelled') return NextResponse.json({ error: 'Already cancelled' }, { status: 400 })

  const bodyParse = await validateBody(req, PublicBookingBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as Record<string, unknown>
  const { action, booking_date, booking_time, cancellation_reason } = body

  if (action === 'cancel') {
    const { data, error } = await supabaseAdmin.from('bookings').update({
      status: 'cancelled', cancelled_at: new Date().toISOString(),
      cancellation_reason: (cancellation_reason as string) || 'Customer cancelled',
      updated_at: new Date().toISOString(),
    }).eq('id', ex.id).select('*,booking_services(name,duration_minutes,color,price),businesses(name,booking_link_slug,timezone)').single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    // Free the booking slot (best-effort)
    if (ex.service_id && ex.booking_date && ex.booking_time) {
      const slotDate = String(ex.booking_date).slice(0, 10)
      const slotTime = String(ex.booking_time).slice(0, 5)
      const { data: slot } = await supabaseAdmin.from('booking_slots')
        .select('id,current_bookings')
        .eq('business_id', ex.business_id)
        .eq('service_id', ex.service_id)
        .eq('slot_date', slotDate)
        .eq('slot_time', slotTime)
        .maybeSingle()
      if (slot) {
        await supabaseAdmin.from('booking_slots')
          .update({ current_bookings: Math.max(0, Number(slot.current_bookings ?? 1) - 1) })
          .eq('id', (slot as { id: string }).id)
      }
    }

    // Send cancellation email (best-effort)
    if (ex.customer_email) {
      const bizName = ex.businesses?.name ?? 'your provider'
      const bookingDate = ex.booking_date ? String(ex.booking_date).slice(0, 10) : ''
      await sendCancellationEmail(ex.customer_email, ex.customer_name, bizName, bookingDate, ex.businesses?.timezone || 'Australia/Sydney')
    }

    const cleaned = publicBooking(data)
    return NextResponse.json({ booking: cleaned })
  }

  if (action === 'reschedule') {
    if (!booking_date) return NextResponse.json({ error: 'booking_date required' }, { status: 400 })
    if (ex.status === 'completed') return NextResponse.json({ error: 'This booking has already happened.' }, { status: 400 })
    const time = String(booking_time ?? ex.booking_time ?? '').slice(0, 5)
    const day = await dayAvailability({ businessId: ex.business_id, date: String(booking_date), serviceId: ex.service_id, partySize: ex.party_size ?? 1, ignoreBookingId: ex.id })
    if (!day.ok) return NextResponse.json({ error: day.error }, { status: day.status })
    if (!day.times.some(t => t.time === time && t.available)) {
      return NextResponse.json({ error: 'That time is not available. Your booking has not changed. Please choose another time.' }, { status: 409 })
    }
    const { data, error } = await supabaseAdmin.from('bookings').update({
      booking_date, booking_time: time,
      ...(day.hasTables ? { table_id: tableFor(day, time, ex.table_id) } : {}),
      updated_at: new Date().toISOString(),
    }).eq('id', ex.id).select('*,booking_services(name,duration_minutes,color,price),businesses(name,booking_link_slug,timezone)').single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    const cleaned = publicBooking(data)
    return NextResponse.json({ booking: cleaned })
  }

  return NextResponse.json({ error: 'action must be cancel or reschedule' }, { status: 400 })
}
