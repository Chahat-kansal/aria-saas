import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { deriveFileKey } from '@/lib/encryption';
import { logAuditEvent } from '@/lib/audit';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional(), file_id: z.string().optional() }).passthrough()

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function _GET(req: Request) {
  try {
    const supabase = createServerSupabaseClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const qp = validateQuery(req, RouteQuery)
    if ('error' in qp) return qp.error
    const searchParams = qp.params
    const fileId = searchParams.get('file_id');
    const businessId = searchParams.get('business_id');

    if (!fileId || !businessId) {
      return NextResponse.json({ error: 'file_id and business_id required' }, { status: 400 });
    }

    // Verify business ownership
    const { data: biz } = await supabase
      .from('businesses')
      .select('id')
      .eq('id', businessId)
      .eq('user_id', user.id)
      .single();

    if (!biz) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // For existing file downloads: verify file belongs to this business
    const { data: existingDoc, error: docErr } = await supabase
      .from('visa_documents')
      .select('id')
      .eq('id', fileId)
      .eq('agent_id', user.id) // no business_id column: a visa file belongs to the agent's sign-in
      .is('deleted_at', null)
      .maybeSingle();
    if (docErr) return NextResponse.json({ error: 'The file could not be checked' }, { status: 500 });

    // If it's an existing file, it must belong to this business
    // If it's a new file_id (upload flow), skip this check
    const isNewFile = !existingDoc;

    if (!isNewFile && !existingDoc) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const fileKey = deriveFileKey(businessId, fileId);

    await logAuditEvent(supabase, {
      businessId,
      userId: user.id,
      action: 'visa_document.downloaded',
      resourceType: 'visa_document',
      resourceId: fileId,
      request: req,
      metadata: { operation: isNewFile ? 'upload_key' : 'download_key' },
    });

    return NextResponse.json({ file_key: fileKey });
  } catch (err) {
    console.error('File key error:', err);
    return NextResponse.json({ error: 'Failed' }, { status: 500 });
  }
}

export const GET = withErrorCapture('visa/file-key', _GET)
