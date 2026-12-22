export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { waitUntil } from '@vercel/functions'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { onActionApproved, onActionExecuted } from '@/lib/aria/hypothesis/outcome-learning'
import { closeCopies } from '@/lib/aria/answer-insight'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// I4-VERIFY: 'executed' is the terminal lifecycle state (pending→approved→executed). It was missing
// here, so the action API could not mark an action executed or create its linked outcome.
const ALLOWED_STATUSES = new Set(['pending', 'approved', 'ignored', 'completed', 'edited', 'executed']);
const ALLOWED_PRIORITIES = new Set(['high', 'medium', 'low']);
const EDITABLE_FIELDS = ['title', 'category', 'recommendation', 'reason', 'expected_impact', 'confidence', 'source'] as const;

// M21 — status and priority are checked against their allowed sets by the handler, which keeps
// its own 'Invalid status' / 'Invalid priority' messages. The schema fixes the types.
const PatchActionBody = z.object({
  status: z.string().nullish(),
  priority: z.string().nullish(),
  payload: z.unknown(),
  actual_impact: z.number().nullish(),
  title: z.string().nullish(),
  category: z.string().nullish(),
  recommendation: z.string().nullish(),
  reason: z.string().nullish(),
  expected_impact: z.string().nullish(),
  confidence: z.string().nullish(),
  source: z.string().nullish(),
  outcome_status: z.string().nullish(),
  outcome_notes: z.string().nullish(),
}).passthrough()

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateOptionalBody(req, PatchActionBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { data: existing } = await supabase
    .from('aria_actions')
    .select('id, business_id, businesses!inner(user_id)')
    .eq('id', params.id)
    .eq('businesses.user_id', user.id)
    .maybeSingle();

  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.status === 'string') {
    if (!ALLOWED_STATUSES.has(body.status)) return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
    update.status = body.status;
    // APPROVE-FIX-2 — reviewed_at / completed_at were written here and do not exist, so every approval was refused
    // (23 Dec, founder: "That wasn't saved"). updated_at above is the time of the answer.
    // I4-VERIFY: stamp the executor on the terminal transition (executed_by_user_id exists on aria_actions)
    if (body.status === 'executed') update.executed_by_user_id = user.id;
  }
  if (typeof body.priority === 'string') {
    if (!ALLOWED_PRIORITIES.has(body.priority)) return NextResponse.json({ error: 'Invalid priority' }, { status: 400 });
    update.priority = body.priority;
  }
  if (body.payload && typeof body.payload === 'object') update.payload = body.payload;
  // actual_impact and the outcome_* fields have no column here: a result is recorded on /actions/[id]/outcome.
  if (typeof body.actual_impact === 'number' || typeof body.outcome_status === 'string' || typeof body.outcome_notes === 'string')
    return NextResponse.json({ error: 'A result is recorded separately from the action.' }, { status: 400 });
  for (const field of EDITABLE_FIELDS) {
    if (typeof body[field] === 'string') update[field] = body[field];
  }

  const { data, error } = await supabase
    .from('aria_actions')
    .update(update)
    .eq('id', params.id)
    .select('*')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // One idea, one answer: its waiting copies close with it, as in Aria Brain.
  if (body.status === 'approved' || body.status === 'ignored') await closeCopies(String(existing.business_id), data);

  // Trigger outcome learning when owner approves (fire-and-forget — never block the response)
  if (body.status === 'approved' && existing?.business_id) {
    waitUntil((async () => {
      try {
        await onActionApproved(params.id, String(existing.business_id))
      } catch (e) {
        console.error('[aria/actions] onActionApproved failed:', (e as Error).message)
      }
    })())
  }

  // I4-VERIFY: create the linked outcome at the TERMINAL state. Idempotent — onActionExecuted skips
  // if onActionApproved already created the outcome, so approved→executed never double-inserts.
  if (body.status === 'executed' && existing?.business_id) {
    waitUntil((async () => {
      try {
        await onActionExecuted(params.id, String(existing.business_id))
      } catch (e) {
        console.error('[aria/actions] onActionExecuted failed:', (e as Error).message)
      }
    })())
  }

  return NextResponse.json({ action: data });
}

export const PATCH = withErrorCapture('aria/actions/[id]', _PATCH)
