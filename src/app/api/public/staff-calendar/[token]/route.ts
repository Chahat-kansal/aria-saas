export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// Without this Next keeps the database answers of a GET that reads no cookies: a stopped address and an old roster were still served.
export const fetchCache = 'force-no-store'
/** TEAM-2 — the calendar file a phone reads by itself. There is no login on a calendar: the long secret in the address is the key (roster-feed.ts). */
import { NextResponse } from 'next/server'
import { feedFor } from '@/lib/staff/roster-feed'

export async function GET(_req: Request, { params }: { params: { token: string } }) {
  try {
    const ics = await feedFor(String(params.token ?? '').replace(/\.ics$/, ''))
    if (!ics) return new NextResponse('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } })
    return new NextResponse(ics, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } })
  } catch (e) {
    // Never an empty calendar on a failure, and never the address in a log.
    console.error('[staff-calendar] not built:', (e as Error).message)
    return new NextResponse('Try again later', { status: 503, headers: { 'Retry-After': '900', 'Cache-Control': 'no-store' } })
  }
}
