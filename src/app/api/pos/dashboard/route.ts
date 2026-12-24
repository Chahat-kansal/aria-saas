export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { startOfDayAEST } from '@/lib/date-au'
import { allRows, orStop } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server';
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture';

interface SaleRow { id: string; total_amount: number | null; payment_method: string | null; created_at: string; served_by: string | null; status: string | null }
interface SessionRow { id: string; opened_at: string; opened_by: string | null; opening_float: number | null; status: string | null }

async function _GET(_req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const todayStart = startOfDayAEST(undefined, await resolveBusinessTimezone(bid)); // the shop's midnight: the server's is 10 or 11 am

  const [todaySales, openSession, recentSales, posUsersOnline] = await Promise.all([
    orStop(allRows(supabase.from('pos_sales')
      .select('total_amount, payment_method, status')
      .eq('business_id', bid)
      .gte('created_at', todayStart.toISOString())
      .eq('status', 'completed').order('id'))),
    supabase.from('pos_cash_sessions')
      .select('id, opened_at, opened_by, opening_float, status')
      .eq('business_id', bid)
      .eq('status', 'open')
      .order('opened_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from('pos_sales')
      .select('id, total_amount, payment_method, created_at, served_by, status')
      .eq('business_id', bid)
      .order('created_at', { ascending: false })
      .limit(10),
    supabase.from('pos_users')
      .select('id, name, last_seen_at:last_login_at')
      .eq('business_id', bid)
      .gte('last_login_at', new Date(Date.now() - 60 * 60_000).toISOString())
      .limit(20),
  ]);

  const sales = (todaySales.data ?? []) as SaleRow[];
  const revenue = sales.reduce((a, s) => a + Number(s.total_amount ?? 0), 0);
  const txCount = sales.length;
  const avgTicket = txCount > 0 ? revenue / txCount : 0;

  const paymentBreakdown: Record<string, number> = {};
  for (const s of sales) {
    const m = s.payment_method ?? 'cash';
    paymentBreakdown[m] = (paymentBreakdown[m] ?? 0) + Number(s.total_amount ?? 0);
  }

  return NextResponse.json({
    today: { revenue, transactions: txCount, avg_ticket: avgTicket, payment_breakdown: paymentBreakdown },
    open_session: openSession.data as SessionRow | null,
    recent_sales: (recentSales.data ?? []) as SaleRow[],
    staff_online: posUsersOnline.data ?? [],
  });
}

export const GET = withBusinessContext('pos/dashboard', _GET);
