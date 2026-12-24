export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { startOfDayAEST } from '@/lib/date-au'
import { allRowsFor, orStop } from '@/lib/pos/read-all'
import { isStockTracked } from '@/lib/products/availability'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'

/**
 * Cross-business "portfolio brain".
 * Returns today's snapshot for EVERY business the user owns — revenue,
 * sale count, low-stock count — so the POS business switcher can show
 * which venue needs attention without the operator switching into it.
 * No competitor (Square / Toast / Oolio) exposes this; each treats
 * locations as silos.
 */
async function _GET() {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: businesses } = await supabase
    .from('businesses')
    .select('id,name,industry')
    .eq('user_id', user.id)
    .or('is_active.eq.true,is_active.is.null')
    .order('created_at', { ascending: true });

  if (!businesses?.length) return NextResponse.json({ portfolio: [] });

  // Each shop's own midnight. The server's is 10 or 11 am, so mornings were missing.
  const ids = businesses.map(b => b.id);
  const startOf = new Map(await Promise.all(ids.map(async id => [id, startOfDayAEST(undefined, await resolveBusinessTimezone(id)).toISOString()] as const)));
  const startIso = [...startOf.values()].sort()[0];

  // One query each, scoped to the user's business IDs only
  const [{ data: sales }, { data: products }] = await Promise.all([
    orStop(allRowsFor(ids, some => supabase
      .from('pos_sales')
      .select('business_id,total_amount,status,created_at')
      .in('business_id', some)
      .eq('status', 'completed')
      .gte('created_at', startIso).order('id'))),
    orStop(allRowsFor(ids, some => supabase
      .from('pos_products')
      .select('business_id,stock_quantity,low_stock_threshold,track_stock,track_inventory,is_active')
      .in('business_id', some).order('id'))),
  ]);

  const portfolio = businesses.map(b => {
    const bizSales = (sales ?? []).filter(s => s.business_id === b.id && new Date(s.created_at) >= new Date(startOf.get(b.id)!));
    const revenue = bizSales.reduce((sum, s) => sum + (Number(s.total_amount) || 0), 0);
    const saleCount = bizSales.length;
    const lowStock = (products ?? []).filter(p =>
      p.business_id === b.id &&
      p.is_active &&
      isStockTracked(p) &&
      (Number(p.stock_quantity) || 0) <= (Number(p.low_stock_threshold) || 5)
    ).length;

    // Simple attention flag — surfaces the venue that needs the operator
    let attention: 'low_stock' | 'no_sales' | null = null;
    if (lowStock > 0) attention = 'low_stock';
    else if (saleCount === 0) attention = 'no_sales';

    return {
      business_id: b.id,
      name: b.name,
      industry: b.industry,
      revenue_today: Number(revenue.toFixed(2)),
      sales_today: saleCount,
      low_stock_count: lowStock,
      attention,
    };
  });

  return NextResponse.json({ portfolio });
}

export const GET = withErrorCapture('pos/portfolio', _GET)
