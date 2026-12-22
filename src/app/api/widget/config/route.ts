import { supabaseAdmin } from '@/lib/supabase';
import { NextResponse } from 'next/server';
import { gateFor } from '@/lib/widget/origin';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ key: z.string().optional() }).passthrough()

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

// Preflight
export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

// Public endpoint — returns only safe display config, never full widget data
async function _GET(req: Request) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const key = searchParams.get('key');

  if (!key) {
    return NextResponse.json({ error: 'key required' }, { status: 400, headers: CORS });
  }

  const { data, error } = await supabaseAdmin
    .from('widget_configs')
    .select('business_id, allowed_domain, bot_name, primary_color, greeting, enabled')
    .eq('api_key', key)
    .single();

  if (error || !data) {
    return NextResponse.json({ error: 'Not found' }, { status: 404, headers: CORS });
  }

  // Not this widget's website: answer "off", so no bubble appears that could not reply anyway.
  const origin = req.headers.get('origin');
  if (!data.enabled || (origin && !(await gateFor(data, origin, 'GET, OPTIONS')).ok)) {
    return NextResponse.json({ enabled: false }, { headers: CORS });
  }

  return NextResponse.json({
    enabled: true,
    bot_name: data.bot_name,
    primary_color: data.primary_color,
    greeting: data.greeting,
  }, { headers: CORS });
}

export const GET = withErrorCapture('widget/config', _GET)
