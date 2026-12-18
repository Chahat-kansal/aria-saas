export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { getAdminClient, logAdminAction, isAdminEmail } from '@/lib/admin';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag } from '@/lib/api/validate'

// M21 — an admin edit of one support ticket. Only `status` and `admin_reply` are read here; every
// other key (priority, …) is passed through to the update untouched, exactly as before.
// LIVE-REPAIR-3 B9 — POST used to insert the raw body, so a request could set id, created_at or
// business_id (attaching the ticket to any business, whose owner then gets the reply
// notification). No in-repo caller sends a POST here, so this list is the support_tickets columns
// from src/types/database.types.ts minus id, business_id and created_at. Other keys are accepted
// and not written.
const SUPPORT_TICKET_CREATE_FIELDS = [
  'admin_reply', 'aria_attempted', 'aria_diagnosis', 'assigned_to', 'category', 'conversation_id',
  'message', 'priority', 'resolution', 'resolved_at', 'source', 'status', 'subject', 'user_email',
] as const
const SupportTicketCreateBody = z.object({
  admin_reply: z.string().nullish(),
  aria_attempted: zFlag.nullish(),
  aria_diagnosis: z.string().nullish(),
  assigned_to: z.string().nullish(),
  category: z.string().nullish(),
  conversation_id: z.string().nullish(),
  message: z.string().nullish(),
  priority: z.string().nullish(),
  resolution: z.string().nullish(),
  resolved_at: z.string().nullish(),
  source: z.string().nullish(),
  status: z.string().nullish(),
  subject: z.string().nullish(),
  user_email: z.string().nullish(),
}).passthrough()

// LIVE-REPAIR-3 — the same fields as POST (status and admin_reply are read by the handler).
const SupportTicketPatchBody = SupportTicketCreateBody

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAdminEmail(user.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { searchParams } = new URL(req.url);
  const status = searchParams.get('status');

  const db = getAdminClient();
  let query = db.from('support_tickets').select('*').order('created_at', { ascending: false });
  if (status) query = query.eq('status', status);

  const { data, error } = await query;
  if (error) {
    if (error.code === '42P01') return NextResponse.json({ tickets: [] });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ tickets: data ?? [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAdminEmail(user.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const parsed = await validateBody(req, SupportTicketCreateBody);
  if ('error' in parsed) return parsed.error;
  const raw = parsed.data as Record<string, unknown>;
  const body: Record<string, unknown> = {};
  for (const k of SUPPORT_TICKET_CREATE_FIELDS) if (k in raw) body[k] = raw[k];
  const db = getAdminClient();
  const { data, error } = await db.from('support_tickets').insert(body).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ticket: data });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAdminEmail(user.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const parsed = await validateBody(req, SupportTicketPatchBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  // LIVE-REPAIR-3 — the update used to take the whole body, so a request could rewrite business_id
  // (and the reply notification below would then go to that business), id or created_at. Same
  // writable list as POST: support_tickets columns minus id, business_id and created_at.
  const raw = body as Record<string, unknown>;
  const update: Record<string, unknown> = {};
  for (const k of SUPPORT_TICKET_CREATE_FIELDS) if (k in raw) update[k] = raw[k];
  if (body.status === 'resolved') update.resolved_at = new Date().toISOString();

  const db = getAdminClient();
  const { data, error } = await db.from('support_tickets').update(update).eq('id', id).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const auditAction = body.admin_reply ? 'reply_ticket' : 'update_ticket'
  await logAdminAction({ admin_email: user.email!, action: auditAction, target_type: 'support_ticket', target_id: id, details: { status: body.status, has_reply: !!body.admin_reply } });
  if (body.admin_reply) {
    const businessId = (data as { business_id?: string } | null)?.business_id;
    if (businessId) {
      const { error: notifError } = await db.from('aria_notifications').insert({
        business_id: businessId,
        type: 'support_reply',
        title: 'Support team replied to your ticket',
        message: String(body.admin_reply).slice(0, 500),
        action_url: '/pos/support',
        action_label: 'View reply',
      });
      if (notifError) console.error('[support/PATCH] aria_notifications insert failed:', notifError.message, notifError.code);
    } else {
      console.warn('[support/PATCH] reply sent but ticket has no business_id — notification skipped, ticket id:', id);
    }
  }
  return NextResponse.json({ ticket: data });
}

export const GET = withErrorCapture('admin/support', _GET)
export const POST = withErrorCapture('admin/support', _POST)
export const PATCH = withErrorCapture('admin/support', _PATCH)
