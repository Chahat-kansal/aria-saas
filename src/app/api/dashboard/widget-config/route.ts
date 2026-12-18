import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag, zNumeric } from '@/lib/api/validate'

// LIVE-REPAIR-3 B6 — the upsert used to spread the whole body, so a request could set api_key and
// chat_token (the public widget's credentials) or id / created_at. No in-repo caller sends a PATCH
// here, so this list is the widget_configs columns from src/types/database.types.ts minus id,
// business_id, created_at, updated_at, api_key and chat_token. Other keys are accepted and not written.
const WIDGET_CONFIG_FIELDS = [
  'age_restricted_policy', 'allowed_domain', 'answer_length', 'appointment_duration_mins',
  'appointment_lead_days', 'appointment_services', 'appointments_enabled', 'assistant_role',
  'bot_name', 'custom_rules', 'delivery_policy', 'enabled', 'escalation_email',
  'escalation_message', 'escalation_phone', 'faqs', 'greeting', 'guardrails',
  'max_bookings_per_slot', 'notification_email', 'notification_phone', 'opening_hours',
  'pickup_policy', 'primary_color', 'recognise_members', 'returns_policy', 'services',
  'show_out_of_stock', 'show_prices', 'show_talk_to_staff', 'stock_visibility', 'tone',
] as const
const WidgetConfigPatchBody = z.object({
  age_restricted_policy: z.string().nullish(),
  allowed_domain: z.string().nullish(),
  answer_length: z.string().nullish(),
  appointment_duration_mins: zNumeric.nullish(),
  appointment_lead_days: zNumeric.nullish(),
  appointment_services: z.string().nullish(),
  appointments_enabled: zFlag.nullish(),
  assistant_role: z.string().nullish(),
  bot_name: z.string().nullish(),
  custom_rules: z.string().nullish(),
  delivery_policy: z.string().nullish(),
  enabled: zFlag.nullish(),
  escalation_email: z.string().nullish(),
  escalation_message: z.string().nullish(),
  escalation_phone: z.string().nullish(),
  faqs: z.unknown().optional(),
  greeting: z.string().nullish(),
  guardrails: z.string().nullish(),
  max_bookings_per_slot: zNumeric.nullish(),
  notification_email: z.string().nullish(),
  notification_phone: z.string().nullish(),
  opening_hours: z.unknown().optional(),
  pickup_policy: z.string().nullish(),
  primary_color: z.string().nullish(),
  recognise_members: zFlag.nullish(),
  returns_policy: z.string().nullish(),
  services: z.string().nullish(),
  show_out_of_stock: zFlag.nullish(),
  show_prices: zFlag.nullish(),
  show_talk_to_staff: zFlag.nullish(),
  stock_visibility: z.string().nullish(),
  tone: z.string().nullish(),
}).passthrough()

async function getActiveBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from('user_active_business')
    .select('business_id').eq('user_id', userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from('businesses').select('id')
    .eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function _GET() {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getActiveBid(supabase, user.id);
  if (!bid) return NextResponse.json({ config: null });

  const { data } = await supabase.from('widget_configs').select('*').eq('business_id', bid).maybeSingle();
  return NextResponse.json({ config: data });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getActiveBid(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const parsed = await validateBody(req, WidgetConfigPatchBody);
  if ('error' in parsed) return parsed.error;
  const raw = parsed.data as Record<string, unknown>;
  const body: Record<string, unknown> = {};
  for (const k of WIDGET_CONFIG_FIELDS) if (k in raw) body[k] = raw[k];

  const { data, error } = await supabase.from('widget_configs').upsert(
    { ...body, business_id: bid, updated_at: new Date().toISOString() },
    { onConflict: 'business_id' }
  ).select().single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ config: data });
}

export const GET = withErrorCapture('dashboard/widget-config', _GET)
export const PATCH = withErrorCapture('dashboard/widget-config', _PATCH)
