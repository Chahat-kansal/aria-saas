export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import Anthropic from '@anthropic-ai/sdk';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zNumeric } from '@/lib/api/validate'
import { finishSms } from '@/lib/aria/insight-text'

const anthropic = new Anthropic();

// M21 — the customer facts an SMS draft is written from. A bad ltv still falls back to the stock message.
const SmsDraftBody = z.object({
  customer_name: z.string().nullish(),
  segment: z.string().nullish(),
  days_since: zNumeric.nullish(),
  ltv: zNumeric.nullish(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { data: _ab } = await supabase.from('user_active_business').select('business_id').eq('user_id', user.id).maybeSingle()
  const bid = (_ab?.business_id as string) ?? null
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 });

  const parsed = await validateBody(req, SmsDraftBody)
  if ('error' in parsed) return parsed.error
  const { customer_name, segment, days_since, ltv } = parsed.data;

  try {
    const msg = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      // FIX-ROUND-6 P3 — headroom for a full 140-char draft (100 tokens could still cut a long one).
      max_tokens: 200,
      messages: [{
        role: 'user',
        content: `Write a friendly SMS for an Australian retail customer. Max 140 chars. No emojis. Australian English.
Customer: ${customer_name}, segment: ${segment}, days since last visit: ${days_since ?? 'unknown'}, LTV: A$${(ltv as number).toFixed(0)}.
${segment === 'At Risk' ? 'They haven\'t visited in a while — win them back.' : 'Thank them and mention a current deal.'}
Return ONLY the message text, nothing else.`,
      }],
    });
    const raw = msg.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map(b => b.text).join('');
    // FIX-ROUND-6 P3 — never a cut-off SMS. This used to `slice(0, 140)` (mid-word) and pass a reply cut
    // at the token cap straight through. A draft that is not whole is refused: no message, so the
    // staff member's text box is left as it was (the client only fills it when `message` is set).
    const text = finishSms(raw, 140, msg.stop_reason);
    if (!text) return NextResponse.json({ message: null, error: "Aria's draft came back incomplete, so it wasn't used. Write the message yourself or try again." });
    return NextResponse.json({ message: text });
  } catch (e) {
    console.error('[sms-draft]', e);
    return NextResponse.json({ message: `Hi ${customer_name}, we miss you! Pop in and see what\'s new.` });
  }
}

export const POST = withErrorCapture('pos/customers/sms-draft', _POST)
