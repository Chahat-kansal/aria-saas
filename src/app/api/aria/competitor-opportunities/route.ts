export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { waitUntil } from '@vercel/functions';
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture';
import { z } from 'zod';
import { validateOptionalBody } from '@/lib/api/validate';

// M21 — this route takes no fields. The two names below are listed only because the handler
// refuses a body that carries either one, whatever its value, with its own message.
const CompetitorOpportunitiesBody = z.object({
  business_id: z.unknown(),
  businessId: z.unknown(),
}).passthrough();

interface Review { text: string; rating: number }
interface Opportunity { competitor: string; complaint_theme: string; advantage: string; message: string }

async function fetchReviews(competitorName: string, city: string, key: string): Promise<Review[]> {
  try {
    const q = encodeURIComponent(`${competitorName} ${city} Australia`);
    const find = await fetch(`https://maps.googleapis.com/maps/api/place/findplacefromtext/json?input=${q}&inputtype=textquery&fields=place_id&key=${key}`);
    const findData = await find.json() as { candidates?: Array<{ place_id?: string }> };
    const pid = findData.candidates?.[0]?.place_id;
    if (!pid) return [];
    const det = await fetch(`https://maps.googleapis.com/maps/api/place/details/json?place_id=${pid}&fields=reviews&key=${key}`);
    const detData = await det.json() as { result?: { reviews?: Array<{ text: string; rating: number }> } };
    return (detData.result?.reviews ?? []).filter(r => r.rating <= 2).slice(0, 5);
  } catch { return []; }
}

// MS13 PHASE 2 — TENANT RESOLVED SERVER-SIDE (pre-authorised fix). body.business_id used to be
// trusted into the businesses/watches reads; it is now rejected outright.
async function _POST(req: Request, _ctx: unknown, { supabase, businessId }: BusinessContext) {
  const bodyParsed = await validateOptionalBody(req, CompetitorOpportunitiesBody);
  if ('error' in bodyParsed) return bodyParsed.error;
  const body = bodyParsed.data;
  if (body.business_id !== undefined || body.businessId !== undefined) {
    return NextResponse.json({ error: 'business_id is resolved server-side — do not send it' }, { status: 400 });
  }
  const business_id = businessId;

  const { data: biz } = await supabase.from('businesses')
    .select('name, suburb, city, industry').eq('id', business_id).maybeSingle();
  const city = (biz?.suburb as string | null) ?? (biz?.city as string | null) ?? 'Melbourne';

  const { data: watches } = await supabase.from('aria_competitor_watches')
    .select('competitor_name').eq('business_id', business_id).eq('is_active', true).limit(5);

  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) return NextResponse.json({ opportunities: [], no_api_key: true });

  const allReviews: { competitor: string; reviews: Review[] }[] = [];
  for (const w of watches ?? []) {
    const reviews = await fetchReviews(w.competitor_name as string, city, key);
    if (reviews.length > 0) allReviews.push({ competitor: w.competitor_name as string, reviews });
  }

  if (allReviews.length === 0) return NextResponse.json({ opportunities: [] });

  let opportunities: Opportunity[] = [];
  let inputTokens = 0, outputTokens = 0, success = false;
  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 });
    const res = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 800,
      temperature: 0.3,
      system: 'You are a competitive marketing strategist for an Australian small business. Return ONLY valid JSON.',
      messages: [{ role: 'user', content: `Business: ${biz?.name ?? 'the business'} (${biz?.industry ?? 'retail'}, ${city})\n\nCompetitor 1-2 star reviews:\n${JSON.stringify(allReviews)}\n\nFor each competitor, extract the main complaint theme and suggest a specific message ${biz?.name ?? 'the business'} can use to win those customers. Return:\n{"opportunities":[{"competitor":"...","complaint_theme":"...","advantage":"...","message":"..."}]}\nMax 3 opportunities. No preamble.` }],
    });
    const text = res.content.filter((b: { type: string; text?: string }) => b.type === 'text').map((b: { type: string; text?: string }) => b.text ?? '').join('');
    inputTokens = res.usage.input_tokens;
    outputTokens = res.usage.output_tokens;
    const clean = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
    const s = clean.indexOf('{'), e = clean.lastIndexOf('}');
    if (s >= 0 && e > s) {
      const parsed = JSON.parse(clean.slice(s, e + 1));
      if (Array.isArray(parsed.opportunities)) { opportunities = parsed.opportunities; success = true; }
    }
  } catch (e) { console.error('[competitor-opportunities] AI failed:', (e as Error).message); }

  waitUntil((async () => {
    try {
      await supabaseAdmin.from('aria_ai_calls').insert({
        business_id, agent_key: 'competitor_opportunities', provider: 'anthropic',
        model_id: 'claude-haiku-4-5-20251001', role: 'competitor',
        input_tokens: inputTokens, output_tokens: outputTokens, success,
      });
    } catch (e) { console.error('[non-fatal]', e) }
  })());

  return NextResponse.json({ opportunities });
}

export const POST = withBusinessContext('aria/competitor-opportunities', _POST);
