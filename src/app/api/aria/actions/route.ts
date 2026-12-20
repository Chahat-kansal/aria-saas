export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, validateQuery } from '@/lib/api/validate'
import { OWNER_VISIBLE_ACTIONS_OR } from '@/lib/aria/ops-alerts'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// M21 — the body as MorningCommandCentre sends it. Every field stays optional here because the
// handler below already answers for a missing one with its own message.
const CreateActionBody = z.object({
  business_id: z.string().nullish(),
  title: z.string().nullish(),
  category: z.string().nullish(),
  priority: z.string().nullish(),
  recommendation: z.string().nullish(),
  reason: z.string().nullish(),
  expected_impact: z.string().nullish(),
  confidence: z.string().nullish(),
  source: z.string().nullish(),
  payload: z.unknown(),
}).passthrough()

const ALLOWED_PRIORITIES = new Set(['high', 'medium', 'low']);

async function ownsBusiness(supabase: ReturnType<typeof createServerSupabaseClient>, businessId: string, userId: string) {
  const { data } = await supabase
    .from('businesses')
    .select('id')
    .eq('id', businessId)
    .eq('user_id', userId)
    .maybeSingle();
  return Boolean(data);
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const businessId = searchParams.get('business_id');
  if (!businessId) return NextResponse.json({ error: 'business_id required' }, { status: 400 });
  if (!(await ownsBusiness(supabase, businessId, user.id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data, error } = await supabase
    .from('aria_actions')
    .select('*')
    .eq('business_id', businessId)
    .or(OWNER_VISIBLE_ACTIONS_OR) // MOBILE-CHECK-2 F2 — no ops alerts to owners
    .order('created_at', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Also fetch active hypotheses to surface alongside actions
  const { data: hypotheses } = await supabaseAdmin
    .from('aria_hypotheses')
    .select('id,title,description,category,predicted_impact_cents,predicted_impact_label,risk_level,confidence,evidence_summary,generated_at,expires_at')
    .eq('business_id', businessId)
    .eq('status', 'active')
    .gt('expires_at', new Date().toISOString())
    .order('confidence', { ascending: false })
    .limit(10)

  return NextResponse.json({ actions: data ?? [], hypotheses: hypotheses ?? [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateOptionalBody(req, CreateActionBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const businessId = body.business_id;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!businessId || !title) return NextResponse.json({ error: 'business_id and title required' }, { status: 400 });
  if (!(await ownsBusiness(supabase, businessId, user.id))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const insert = {
    business_id: businessId,
    title,
    category: typeof body.category === 'string' ? body.category : null,
    priority: body.priority && ALLOWED_PRIORITIES.has(body.priority) ? body.priority : 'medium',
    recommendation: typeof body.recommendation === 'string' ? body.recommendation : null,
    reason: typeof body.reason === 'string' ? body.reason : null,
    expected_impact: typeof body.expected_impact === 'string' ? body.expected_impact : null,
    confidence: typeof body.confidence === 'string' ? body.confidence : null,
    source: typeof body.source === 'string' ? body.source : 'api',
    payload: body.payload && typeof body.payload === 'object' ? body.payload : {},
  };

  const { data, error } = await supabase
    .from('aria_actions')
    .insert(insert)
    .select('*')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ action: data }, { status: 201 });
}

export const GET = withErrorCapture('aria/actions', _GET)
export const POST = withErrorCapture('aria/actions', _POST)
