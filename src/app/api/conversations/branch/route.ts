import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — branch a chat: which conversation, and the index of the last message to keep. The handler keeps its own 'Not found'.
const BranchBody = z.object({
  conversationId: z.string().nullish(),
  fromMessageIndex: z.number().nullish(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, BranchBody);
  if ('error' in parsed) return parsed.error;
  const { conversationId, fromMessageIndex } = parsed.data;

  const { data: original } = await supabase
    .from('conversations')
    .select('*')
    .eq('id', conversationId)
    .eq('user_id', user.id)
    .single();

  if (!original) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const branchedMessages = (original.messages as any[]).slice(0, (fromMessageIndex as number) + 1);

  const { data: branch } = await supabase
    .from('conversations')
    .insert({
      user_id: user.id,
      title: `🌿 Branch of: ${original.title}`,
      messages: branchedMessages,
      aimodel: original.aimodel,
      parent_conversation_id: conversationId,
      branch_point: fromMessageIndex,
    })
    .select()
    .single();

  return NextResponse.json({ conversationId: branch?.id, title: branch?.title });
}

export const POST = withErrorCapture('conversations/branch', _POST)
