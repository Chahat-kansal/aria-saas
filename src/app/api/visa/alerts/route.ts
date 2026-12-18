import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, zFlag } from '@/lib/api/validate'

// M21 — marking one immigration alert read or unread. No in-repo caller, so the types are kept wide.
// The handler keeps its own 'id is required'.
const UpdateAlertBody = z.object({
  id: zId.nullish(),
  is_read: zFlag.nullish(),
}).passthrough()

async function _GET() {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: alerts, error } = await supabase
    .from('immigration_alerts')
    .select('*')
    .eq('agent_id', user.id)
    .eq('is_read', false)
    .order('detected_at', { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(alerts);
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, UpdateAlertBody);
  if ('error' in parsed) return parsed.error;
  const { id, is_read } = parsed.data;
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });

  const { error } = await supabase
    .from('immigration_alerts')
    .update({ is_read })
    .eq('id', id)
    .eq('agent_id', user.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('visa/alerts', _GET)
export const PATCH = withErrorCapture('visa/alerts', _PATCH)
