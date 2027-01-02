export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { openTimes } from '@/lib/bookings/open-times'
import { toMin, type PosTableRow } from '@/lib/booking/availability'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional(), date: z.string().optional(), party_size: z.string().optional(), service_id: z.string().optional(), time: z.string().optional(), token: z.string().optional() }).passthrough()

export async function GET(req: Request) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id')
  const date = searchParams.get('date')
  const service_id = searchParams.get('service_id')
  const time = searchParams.get('time') // when set, also return per-table/area breakdown for this exact slot
  const partySize = Math.max(1, parseInt(searchParams.get('party_size') ?? '1') || 1)
  // The manage page moves an existing booking: its own service, party size and time decide what is free.
  const token = searchParams.get('token')
  let moving: { id: string; service_id: string | null; party_size: number | null } | null = null
  if (token && business_id) {
    const { data, error: readErr } = await supabaseAdmin.from('bookings').select('id, service_id, party_size').eq('booking_token', token).eq('business_id', business_id).maybeSingle()
    if (readErr) console.error('[bookings/availability] read failed:', readErr.message)
    moving = data
  }
  if (!business_id || !date) return NextResponse.json({ error: 'business_id and date required' }, { status: 400 })

  const day = await openTimes({ businessId: business_id, date, serviceId: moving?.service_id ?? service_id, partySize: moving?.party_size ?? partySize, ignoreBookingId: moving?.id })
  if (!day.ok) return NextResponse.json({ error: day.error, slots: [] }, { status: day.status })
  if (!day.open) return NextResponse.json({ slots: [], closed: true })
  const { times: availability, mode, hasTables, eligibleTables, decorative: decorativeElements, tableFreeAt } = day
  const slots = availability.filter(a => a.available).map(a => a.time)

  const payload: Record<string, unknown> = { slots, availability }

  if (time && hasTables) {
    const t = toMin(time)
    if (t !== null) {
      const freeTables = eligibleTables
        .filter(tb => tableFreeAt(tb.id, t))
        .map(tb => tb.id)

      const toElement = (tb: PosTableRow, free?: boolean) => ({
        id: tb.id,
        element_type: (tb.element_type ?? 'table') as 'table' | 'bar' | 'counter' | 'kitchen' | 'entrance' | 'wall' | 'plant',
        name: tb.name || 'Table',
        display_name: tb.display_name,
        seats: tb.seats ?? 0,
        shape: (tb.shape ?? 'square') as 'square' | 'round' | 'rectangle' | 'booth',
        pos_x: tb.pos_x ?? 0,
        pos_y: tb.pos_y ?? 0,
        width: tb.width ?? 72,
        height: tb.height ?? 72,
        rotation: tb.rotation ?? 0,
        seating_area: tb.seating_area,
        free,
      })

      // Only tables the current mode makes reachable are drawn — a customer in 'table' mode
      // should never see (or be confused by) an owner-only table on the same canvas.
      payload.elements = [
        ...eligibleTables.map(tb => toElement(tb, freeTables.includes(tb.id))),
        ...decorativeElements.map(tb => toElement(tb)),
      ]

      const areaMap = new Map<string, { area: string; free: number; total: number }>()
      for (const tb of eligibleTables) {
        const area = tb.seating_area || 'General'
        const entry = areaMap.get(area) ?? { area, free: 0, total: 0 }
        entry.total += 1
        if (freeTables.includes(tb.id)) entry.free += 1
        areaMap.set(area, entry)
      }
      payload.areas = Array.from(areaMap.values())
      payload.booking_table_mode = mode
    }
  }

  return NextResponse.json(payload)
}
