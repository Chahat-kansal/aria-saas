import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { z } from 'zod';
import { validateBody } from '@/lib/api/validate';

// M21 — the owner's explanation for a business under review.
const ReviewBody = z.object({
  owner_explanation: z.string().nullish(),
}).passthrough();

export async function POST(request: NextRequest) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(request, ReviewBody);
  if ('error' in parsed) return parsed.error;
  const { owner_explanation } = parsed.data;

  const { data: biz } = await supabaseAdmin
    .from('businesses')
    .select('id')
    .eq('user_id', user.id)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 });

  const { error } = await supabaseAdmin
    .from('business_review_requests')
    .update({ owner_explanation, status: 'pending' })
    .eq('business_id', biz.id)
    .eq('user_id', user.id);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
