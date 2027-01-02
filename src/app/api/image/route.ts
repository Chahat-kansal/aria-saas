import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { requirePaidMedia } from '@/lib/studio/paid-media-gate'

// M21 — an image prompt and its DALL-E options. The handler keeps its own messages.
const ImageBody = z.object({
  prompt: z.string().nullish(),
  size: z.string().nullish(),
  quality: z.string().nullish(),
  style: z.string().nullish(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: business } = await supabase
    .from('businesses')
    .select('plan')
    .eq('user_id', user.id)
    .single();

  if (business?.plan !== 'pro') {
    return NextResponse.json({ error: 'Image generation requires Pro plan.' }, { status: 403 });
  }

  const parsed = await validateBody(req, ImageBody);
  if ('error' in parsed) return parsed.error;
  const { prompt, size = '1024x1024', quality = 'standard', style = 'vivid' } = parsed.data;
  if (!prompt?.trim()) return NextResponse.json({ error: 'Prompt required' }, { status: 400 });
  if (prompt.length > 4000) return NextResponse.json({ error: 'Prompt too long' }, { status: 400 });

  const validSizes = ['1024x1024', '1792x1024', '1024x1792'];
  if (!validSizes.includes(size as string)) return NextResponse.json({ error: 'Invalid size' }, { status: 400 });

  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json({ error: 'OPENAI_API_KEY not configured' }, { status: 500 });
  }

  // PAID-MEDIA-LIMITS — daily limit per person, counted just before the paid call.
  const limited = await requirePaidMedia('project-image', user.id)
  if (limited) return limited

  try {
    const res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({ model: 'dall-e-3', prompt, n: 1, size, quality, style, response_format: 'url' }),
    });
    const data = await res.json();
    if (!res.ok) return NextResponse.json({ error: data.error?.message || 'Generation failed' }, { status: res.status });
    return NextResponse.json({ url: data.data[0].url, revised_prompt: data.data[0].revised_prompt });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export const POST = withErrorCapture('image', _POST)
