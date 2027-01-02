export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { meteoUrl } from '@/lib/weather-address'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ lat: z.string().optional(), lng: z.string().optional(), mode: z.string().optional(), tz: z.string().optional() }).passthrough()

// Server-side proxy for open-meteo so the browser never calls an external host
// directly (which CSP connect-src would block). Clients call /api/weather instead.
// mode=forecast → next 2 days (weather code + rain chance)
// mode=history  → last 30 days precipitation
// mode=now      → the temperature now, and today's high and low (ARIA-PHONE-2)
// mode=full     → now, the next hours and seven days (ARIA-PHONE-4)
async function _GET(req: Request) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const lat = Number(searchParams.get('lat') ?? '-37.8136')   // default Melbourne
  const lng = Number(searchParams.get('lng') ?? '144.9631')
  const asked = searchParams.get('mode'), mode = asked === 'history' || asked === 'now' || asked === 'full' ? asked : 'forecast'
  // FIX-ROUND-3A P2 — optional venue timezone so "tomorrow" is the venue's tomorrow. IANA names only.
  const tzParam = searchParams.get('tz')
  const tz = tzParam && /^[A-Za-z_]+(\/[A-Za-z_+-]+){1,2}$/.test(tzParam) ? tzParam : 'Australia/Melbourne'

  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return NextResponse.json({ error: 'invalid coordinates' }, { status: 400 })
  }

  const base = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&timezone=${encodeURIComponent(tz)}`
  const url = mode === 'history'
    ? `${base}&daily=precipitation_sum&past_days=30&forecast_days=0`
    : mode === 'now'
    ? `${base}&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&forecast_days=1`
    : mode === 'full'
    ? `${base}&current=temperature_2m,weather_code,is_day&hourly=temperature_2m,weather_code,precipitation_probability,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=7`
    : `${base}&daily=weathercode,precipitation_probability_max&forecast_days=2`

  try {
    const r = await fetch(meteoUrl(url), { signal: AbortSignal.timeout(5000) })
    if (!r.ok) return NextResponse.json({ daily: null }, { status: 200 })
    const data = await r.json()
    return NextResponse.json(data)
  } catch {
    return NextResponse.json({ daily: null }, { status: 200 })
  }
}

export const GET = withErrorCapture('weather', _GET)
