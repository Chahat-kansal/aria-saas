export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { todayAEST } from '@/lib/date-au'
import { getRevenueSnapshot } from '@/lib/aria/revenue-snapshot'
import { belowPar } from '@/lib/aria/watchers/parse'
import { listApprovals } from '@/lib/aria/approvals'
import { closeLines, episodeLines } from '@/lib/aria/episode/script'
import { resolveMembership } from '@/lib/access/membership'
import { loadMoney } from '@/lib/money/load'
import { toAESTWallClock } from '@/lib/date-au'

/** GAPS-1 (#42) — GET → { date, lines } — today's minute, written in code from the business's own records. $0. */
const minus = (ymd: string, days: number) => new Date(Date.parse(ymd + 'T00:00:00Z') - days * 86_400_000).toISOString().slice(0, 10)
const dayName = (ymd: string) => new Date(ymd + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', timeZone: 'UTC' })

/** MS-WATCH (M95b) — ?close=<when the day was closed>: that trading day, from the same figures as Made today, for the same people who may see those. */
const Query = z.object({ close: z.string().max(40).optional() }).passthrough()
async function closing(at: string, bid: string, userId: string) {
  const t = Date.parse(at), now = Date.now()
  if (!(t <= now + 300_000) || now - t > 36 * 3600_000) return NextResponse.json({ error: 'That closing is too long ago.' }, { status: 400 })
  if (!(await resolveMembership(userId, bid))) return NextResponse.json({ error: 'Only the owner or a manager can hear this.' }, { status: 403 })
  const [m, waiting] = await Promise.all([loadMoney(bid, new Date(t)), listApprovals(bid)].map(p => (p as Promise<unknown>).catch((e: Error) => { console.error('[episode] closing unread:', e.message); return null }))) as [Awaited<ReturnType<typeof loadMoney>> | null, Awaited<ReturnType<typeof listApprovals>> | null]
  // Closed just after midnight, in a shop whose hours end before it: the day that was closed is the one before.
  const late = !!m && !m.day_words && m.today.transactions === 0 && m.yesterday.transactions > 0 && toAESTWallClock(at, await resolveBusinessTimezone(bid)).getUTCHours() < 5
  const day = m && (late ? m.yesterday : m.today)
  return NextResponse.json({ date: day?.from ?? null, lines: closeLines({ dayName: day ? dayName(day.from) : 'the day', day, waiting: waiting && { total: waiting.total, first: waiting.items[0]?.title ?? null } }) })
}

async function _GET(req: Request, _ctx: unknown, { businessId: bid, userId }: BusinessContext) {
  const q = validateQuery(req, Query); if ('error' in q) return q.error
  const close = q.params.get('close')
  if (close) return closing(close, bid, userId)
  const tz = await resolveBusinessTimezone(bid)
  const today = todayAEST(tz), y = minus(today, 1)
  const tryRead = <T,>(what: string, p: Promise<T>): Promise<T | null> => p.catch(e => { console.error('[episode] ' + what + ' unread:', (e as Error).message); return null })
  const takings = (d: string) => getRevenueSnapshot(bid, d, tz).then(s => ({ revenue: s.revenue, sales: s.transaction_count }))
  const [yesterday, lastWeek, waiting, stock, books, biz] = await Promise.all([
    tryRead('yesterday', takings(y)), tryRead('last week', takings(minus(y, 7))), tryRead('waiting', listApprovals(bid)),
    allRows(supabaseAdmin.from('pos_products').select('name, stock_quantity, reorder_point, low_stock_threshold').eq('business_id', bid).eq('is_active', true).not('track_stock', 'is', false).not('track_inventory', 'is', false).order('id')),
    supabaseAdmin.from('bookings').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('booking_date', today).neq('status', 'cancelled'),
    supabaseAdmin.from('businesses').select('owner_name').eq('id', bid).maybeSingle(),
  ])
  for (const [w, r] of [['stock', stock], ['bookings', books], ['name', biz]] as const) if (r.error) console.error('[episode] ' + w + ' unread:', r.error.message)
  const low = stock.error ? null : ((stock.data ?? []) as Array<{ name: string | null; stock_quantity: number | null; reorder_point: number | null; low_stock_threshold: number | null }>).filter(p => belowPar(p) === true)
  return NextResponse.json({ date: today, lines: episodeLines({
    name: String(biz.data?.owner_name ?? '').trim().split(/\s+/)[0] || null, dayName: dayName(today), yesterdayName: dayName(y), yesterday, lastWeek,
    low: low && { count: low.length, names: low.map(p => p.name ?? '').filter(Boolean).slice(0, 2) }, bookings: books.error ? null : books.count ?? 0,
    waiting: waiting && { total: waiting.total, first: waiting.items[0]?.title ?? null },
  }) })
}
export const GET = withBusinessContext('aria/episode', _GET)
