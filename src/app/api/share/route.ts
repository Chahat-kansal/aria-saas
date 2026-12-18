import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod';
import { validateBody } from '@/lib/api/validate';

// M21 — the conversation to share or unshare. The handler keeps its own messages.
const ShareBody = z.object({
  conversationId: z.string().nullish(),
}).passthrough();

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, ShareBody);
  if ('error' in parsed) return parsed.error;
  const { conversationId } = parsed.data;

  // LIVE-REPAIR-4 C3 — a failed read or token write answers 500, never a share link that does not work.
  const { data: conv, error: convErr } = await supabase
    .from('conversations')
    .select('share_token')
    .eq('id', conversationId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (convErr) return NextResponse.json({ error: convErr.message }, { status: 500 });
  if (!conv) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  let token = conv.share_token;
  if (!token) {
    token = crypto.randomBytes(16).toString('hex');
    const { error: tokenErr } = await supabase.from('conversations').update({ share_token: token }).eq('id', conversationId);
    if (tokenErr) return NextResponse.json({ error: tokenErr.message }, { status: 500 });
  }

  const shareUrl = `${process.env.NEXT_PUBLIC_APP_URL || ''}/share/${token}`;
  return NextResponse.json({ shareUrl, token });
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, ShareBody);
  if ('error' in parsed) return parsed.error;
  const { conversationId } = parsed.data;
  const { error: unshareErr } = await supabase.from('conversations').update({ share_token: null }).eq('id', conversationId).eq('user_id', user.id);
  if (unshareErr) return NextResponse.json({ error: unshareErr.message }, { status: 500 });
  return NextResponse.json({ success: true });
}

export const POST = withErrorCapture('share', _POST)
export const DELETE = withErrorCapture('share', _DELETE)
