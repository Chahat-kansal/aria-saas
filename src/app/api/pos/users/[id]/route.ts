export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { must } from '@/lib/db/saved'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { staffPinColumns, isDuplicatePinError } from '@/lib/pos/staff-pin'
import { z } from 'zod'
import { validateOptionalBody, zFlag, zId } from '@/lib/api/validate'

// M21 — edits to one POS user. name is trimmed with no null guard, so null is refused here
// (it used to 500). The handler keeps its own 'business_id required' and PIN-format messages.
const PosUserPatchBody = z.object({
  business_id: z.string().nullish(),
  name: z.string().optional(),
  pin: z.string().nullish(),
  role: z.string().nullish(),
  permissions: z.unknown(),
  is_active: zFlag.nullish(),
  manager_pin: zId.nullish(),
}).passthrough()

async function _PATCH(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateOptionalBody(req, PosUserPatchBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const { business_id, name, pin, role, permissions, is_active, manager_pin } = body;
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  if (pin && !/^\d{4}$/.test(pin)) {
    return NextResponse.json({ error: 'PIN must be exactly 4 digits' }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};
  if (name !== undefined) updates.name = name.trim();
  // SEC-PIN-2 — writing `pin` alone left `pin_hash` STALE. verify-pin prefers the hash when present
  // (verify-pin/route.ts:40-42, read before writing this), so changing a PIN here kept the OLD PIN
  // working and rejected the new one. Not just a storage problem — a correctness one.
  // SEC-PIN-3 §1 — `updates.pin` removed; the helper writes pin_hash + pin_lookup. The lookup was
  // missing here too, so CHANGING a PIN used to leave pin_lookup pointing at the OLD one: the
  // manager-override screen kept finding the person by their previous PIN.
  if (pin !== undefined) {
    Object.assign(updates, await staffPinColumns(String(business_id), String(pin)));
  }
  if (role !== undefined) updates.role = role;
  if (permissions !== undefined) updates.permissions = permissions;
  if (is_active !== undefined) updates.is_active = is_active;
  if (manager_pin !== undefined) updates.manager_pin = manager_pin;

  const { data, error } = await supabase
    .from('pos_users')
    .update(updates)
    .eq('id', params.id)
    .eq('business_id', business_id)
    .select('id, business_id, name, role, permissions, is_active, last_login_at')
    .single();

  if (isDuplicatePinError(error)) {
    return NextResponse.json({ error: 'That PIN is already used by someone else here. Pick another.' }, { status: 409 });
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ user: data });
}

async function _DELETE(req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const business_id = searchParams.get('business_id');
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 });

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single();
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Deactivate rather than delete
  must(await supabase.from('pos_users').update({ is_active: false }).eq('id', params.id).eq('business_id', business_id), 'pos_users update');
  return NextResponse.json({ ok: true });
}

export const PATCH = withErrorCapture('pos/users/[id]', _PATCH)
export const DELETE = withErrorCapture('pos/users/[id]', _DELETE)
