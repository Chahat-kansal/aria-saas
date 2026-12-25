export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { must } from '@/lib/db/saved'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// M21 B6 — owner disconnects Square.
const SquareDisconnectBody = z.object({ business_id: zId.nullish() }).passthrough()

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bodyParse = await validateBody(req, SquareDisconnectBody)
  if ('error' in bodyParse) return bodyParse.error
  const { business_id } = bodyParse.data as { business_id?: string };
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  // Verify ownership
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // SEC-5 — delete the encrypted connection record (keeps square_items/sales/customers for history)
  await supabaseAdmin.from('pos_oauth_integrations').delete()
    .eq('business_id', business_id).eq('integration_key', 'square');

  // Revert data source
  must(await supabase.from('businesses').update({
    data_source: 'aria_pos',
    square_connected: false,
  }).eq('id', business_id), 'businesses update');

  return NextResponse.json({ ok: true });
}

export const DELETE = withErrorCapture('integrations/square/disconnect', _DELETE)
