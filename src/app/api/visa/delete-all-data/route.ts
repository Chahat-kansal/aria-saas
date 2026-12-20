import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { logAuditEvent } from '@/lib/audit';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// M21 — the typed confirmation for removing a business's visa data. The handler keeps its own
// 'Confirmation required' and still compares the exact phrase itself.
const DeleteAllVisaDataBody = z.object({
  confirm: z.string().nullish(),
}).passthrough()

export const runtime = 'nodejs';

async function _DELETE(req: Request) {
  try {
    const supabase = createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const qp = validateQuery(req, RouteQuery)
    if ('error' in qp) return qp.error
    const searchParams = qp.params
    const businessId = searchParams.get('business_id');
    if (!businessId) {
      return NextResponse.json({ error: 'business_id required' }, { status: 400 });
    }

    const parsed = await validateBody(req, DeleteAllVisaDataBody);
    if ('error' in parsed) return parsed.error;
    const body = parsed.data;
    if (body?.confirm !== 'DELETE ALL VISA DATA') {
      return NextResponse.json(
        { error: 'Confirmation required. Send { confirm: "DELETE ALL VISA DATA" }' },
        { status: 400 }
      );
    }

    // Verify ownership
    const { data: biz } = await supabase
      .from('businesses')
      .select('id, name')
      .eq('id', businessId)
      .eq('user_id', user.id)
      .single();

    if (!biz) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const deletedAt = new Date().toISOString();
    const scheduledAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    // Soft-delete all visa data
    // LIVE-REPAIR-3 D2 — each update's error is checked; before, a failed soft-delete still
    // answered ok:true and logged the deletion as requested. Retrying is safe (`deleted_at is null`).
    const softDeletes = await Promise.all([
      supabase
        .from('visa_clients')
        .update({ deleted_at: deletedAt, deletion_scheduled_at: scheduledAt })
        // LIVE-REPAIR-3 — visa_clients has no business_id column (live schema: agent_id). Only the
        // filter column changed: same soft-delete, now aimed at the caller's own clients.
        .eq('agent_id', user.id)
        .is('deleted_at', null),
      supabase
        .from('visa_applications')
        .update({ deleted_at: deletedAt, deletion_scheduled_at: scheduledAt })
        .eq('agent_id', user.id) // LIVE-REPAIR-3 — filter column only (live schema: agent_id, no business_id)
        .is('deleted_at', null),
      supabase
        .from('visa_documents')
        .update({ deleted_at: deletedAt, deletion_scheduled_at: scheduledAt })
        .eq('agent_id', user.id) // LIVE-REPAIR-3 — filter column only (live schema: agent_id, no business_id)
        .is('deleted_at', null),
    ]);
    const softDeleteErr = softDeletes.find((r) => r.error)?.error;
    if (softDeleteErr) {
      console.error('Delete visa data error:', softDeleteErr.message);
      return NextResponse.json({ error: 'Deletion failed' }, { status: 500 });
    }

    await logAuditEvent(supabase, {
      businessId,
      userId: user.id,
      action: 'data.deletion_requested',
      resourceType: 'visa_data',
      request: req,
      metadata: {
        business_name: biz.name,
        hard_deletion_scheduled_at: scheduledAt,
      },
    });

    return NextResponse.json({
      ok: true,
      message: 'All visa data has been soft-deleted. Hard deletion scheduled for 30 days from now.',
      hard_deletion_date: scheduledAt,
    });
  } catch (err) {
    console.error('Delete visa data error:', err);
    return NextResponse.json({ error: 'Deletion failed' }, { status: 500 });
  }
}

export const DELETE = withErrorCapture('visa/delete-all-data', _DELETE)
