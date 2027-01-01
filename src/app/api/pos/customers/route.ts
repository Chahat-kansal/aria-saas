export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { verifyBusinessAccess } from '@/lib/auth/verify-business-access'
import { encryptCustomerPII } from '@/lib/aria/customer-pii'
import { toE164AU } from '@/lib/phone'
import { linkLoyaltyIdentity } from '@/lib/loyalty/link-identity'
import { joinCreditFields } from '@/lib/loyalty/join-credit-store'
import { logger } from '@/lib/observability/logger'
import { z } from 'zod'
import { validateBody, zFlag, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({
  business_id: z.string().optional(), id: z.string().optional(), q: z.string().optional(),
  tag: z.string().optional(), sort: z.string().optional(), limit: z.string().optional(), offset: z.string().optional(),
}).passthrough()

// LIVE-REPAIR-5 A2 — PATCH used to spread the whole body into pos_customers, so a request could
// rewrite id/business_id/created_at, the loyalty invite token, or a loyalty balance directly
// (balances may only move through the loyalty engine). Writable columns are the live pos_customers
// columns (information_schema, 18 Dec 2026) minus id, business_id, created_at,
// loyalty_invite_token, points_balance, stamps_count, loyalty_points and loyalty_balance.
// MS-BOOK (M103) — and minus credit_limit_cents and current_balance_cents: a limit is set by the owner in
// /api/pos/accounts, and a balance is the ledger added up. No screen ever sent either one here.
const CUSTOMER_PATCH_WRITABLE = [
  'customer_group_id', 'name', 'email', 'phone', 'total_spent', 'visit_count', 'balance', 'notes',
  'group_id', 'account_balance', 'price_list_id', 'total_spend', 'last_visit', 'group_name',
  'account_number', 'birthday', 'tags',
  'last_visit_at', 'marketing_consent', 'updated_at', 'abn', 'tax_exempt', 'tax_exempt_type',
  'tax_exempt_certificate', 'tax_exempt_expires_at', 'square_customer_id', 'shopify_customer_id',
  'source', 'lightspeed_customer_id', 'rfm_recency_score', 'rfm_frequency_score',
  'rfm_monetary_score', 'rfm_score_total', 'segment', 'segment_updated_at', 'days_since_visit',
  'lifetime_value_cents', 'custom_fields', 'review_request_sent_at', 'loyalty_tier',
  'total_lifetime_spend', 'referral_code', 'deleted_at', 'rfm_segment', 'churn_risk_score',
  'churn_risk_updated_at', 'email_enc', 'phone_enc', 'name_enc', 'notes_enc', 'sms_consent',
  'email_consent', 'consent_captured_at', 'consent_source', 'loyalty_identity_id',
  'loyalty_invite_sent_at', 'whatsapp_consent', 'whatsapp_opt_in_at', 'merged_into',
  'leaderboard_opt_out', 'last_digest_at',
] as const
const CustomerPatchBody = z.object({
  name: z.string().nullish(),
  email: z.string().nullish(),
  phone: z.string().nullish(),
  notes: z.string().nullish(),
  sms_consent: zFlag.nullish(),
  email_consent: zFlag.nullish(),
}).passthrough()

async function getBusinessId(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase
    .from('user_active_business')
    .select('business_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase
    .from('businesses')
    .select('id')
    .eq('user_id', userId)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const q = searchParams.get('q');
  const id = searchParams.get('id');
  const explicitBid = searchParams.get('business_id');

  // Use explicit business_id from POS terminal (staff PIN mode) or fall back to auth lookup
  const bid = explicitBid ?? await getBusinessId(supabase, user.id);
  if (!bid) return NextResponse.json({ customers: [] });
  const denied = await verifyBusinessAccess(user.id, bid);
  if (denied) return denied;

  // Fetch a single customer by ID
  if (id) {
    const { data: customer, error } = await supabase
      .from('pos_customers')
      .select('*')
      .eq('id', id)
      .eq('business_id', bid)
      .is('deleted_at', null)
      .maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ customer: customer ?? null });
  }

  const sp = searchParams;
  const tag    = sp.get('tag');
  const sortBy = sp.get('sort') ?? 'last_visit_at';
  const limit  = Math.min(parseInt(sp.get('limit') ?? '50'), 200);
  const offset = parseInt(sp.get('offset') ?? '0');

  let query = supabase
    .from('pos_customers')
    .select('id, name, phone, email, birthday, tags, points_balance, stamps_count, loyalty_points, total_spent, visit_count, last_visit_at, last_visit, marketing_consent, sms_consent, email_consent, consent_source, consent_captured_at, notes, created_at, group_id, group_name, customer_group_id, price_list_id')
    .eq('business_id', bid)
    .is('deleted_at', null)
    .range(offset, offset + limit - 1);

  if (sortBy === 'total_spent') query = query.order('total_spent', { ascending: false });
  else if (sortBy === 'visit_count') query = query.order('visit_count', { ascending: false });
  else query = query.order('last_visit_at', { ascending: false, nullsFirst: false });
  query = query.order('id'); // pages need one fixed order

  if (q) {
    query = query.or(`name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`);
  }
  if (tag) {
    query = query.contains('tags', [tag]);
  }

  const { data: customers, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ customers: customers || [] });
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBusinessId(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const { name, email, phone, birthday, notes, tags, marketing_consent, sms_consent, email_consent, group_id, group_name, account_number, at_till, till_person } = await req.json();
  if (!name) return NextResponse.json({ error: 'name is required' }, { status: 400 });

  // CONSENT-COLLECTION-1: capture express per-channel consent at add-time. The form's two opt-in
  // toggles arrive as sms_consent/email_consent (default OFF). Stamp provenance; keep the legacy
  // marketing_consent flag in sync (true if either channel opted in) for back-compat.
  const smsOptIn = !!sms_consent;
  const emailOptIn = !!email_consent;
  const anyOptIn = smsOptIn || emailOptIn;

  // S-PHONE-E164 — normalise BEFORE the duplicate check and the insert. A raw check compared
  // 0412345678 against a stored +61412345678 and found nothing, so the "duplicate phone" guard
  // below waved through the exact duplicate it exists to stop.
  const e164Phone = phone ? (toE164AU(phone) ?? phone) : phone;

  // Duplicate phone check
  if (phone) {
    const { data: existingPhone } = await supabase.from('pos_customers')
      .select('id').eq('business_id', bid).eq('phone', e164Phone).maybeSingle();
    if (existingPhone) {
      return NextResponse.json({ error: 'customer_exists', customer_id: existingPhone.id, message: 'A customer with that phone number already exists' }, { status: 409 });
    }
  }

  if (email) {
    const { data: existing } = await supabase.from('pos_customers')
      .select('id').eq('business_id', bid).eq('email', email).maybeSingle();
    if (existing) {
      return NextResponse.json({ error: 'customer_exists', customer_id: existing.id }, { status: 409 });
    }
  }

  // STEAL-1 P1 — who signed them up, when the POS made this request. Never throws, bounded wait.
  const credit = at_till === true ? await joinCreditFields(bid, 'till', till_person) : {};

  const { data: customer, error } = await supabase
    .from('pos_customers')
    .insert({
      ...credit,
      business_id: bid, name,
      email: email || null, phone: e164Phone || null,
      birthday: birthday || null, notes: notes || null,
      // SEC-4 — dual-write encrypted PII alongside retained plaintext
      ...encryptCustomerPII({ name, email: email || null, phone: e164Phone || null, notes: notes || null }, bid),
      tags: tags ?? [],
      marketing_consent: !!marketing_consent || anyOptIn,
      sms_consent: smsOptIn, email_consent: emailOptIn,
      consent_captured_at: new Date().toISOString(), consent_source: 'pos_add',
      loyalty_points: 0, points_balance: 0, stamps_count: 0,
      total_spent: 0, visit_count: 0,
      group_id: group_id || null, group_name: group_name || null,
      account_number: account_number || null,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // ARIA-LOYALTY-FIX-1 §1 — a customer added at the till now gets a loyalty identity, the same
  // find-or-create the public enrol route uses. Before this, only self-enrollers and self-sign-ins
  // ever got one, so counter enrolment — the way cafés actually enrol people — built no loyalty
  // base: 48 of Sip's 51 customers are unlinked.
  //
  // AFTER the insert and fully swallowed: the customer already exists at this point, and a loyalty
  // bookkeeping failure must never be the reason a cashier cannot add someone mid-sale. Awaited
  // rather than fire-and-forget because a serverless invocation can end before a floating promise
  // resolves — two short queries is the right price for the link actually being written.
  const link = await linkLoyaltyIdentity(supabase, {
    customerId: customer.id as string,
    email: email || null,
    phone: e164Phone || null,
  });
  if (link.reason === 'no_contact') {
    // Name-only record: nothing to identify this person by across venues. Expected, not an error.
    logger.info('pos/customers created without loyalty identity (no phone or email)', { businessId: bid });
  } else if (link.reason === 'failed') {
    logger.warn('pos/customers loyalty identity link failed (non-fatal)', { businessId: bid });
  } else if (link.reason === 'identity_taken') {
    // ARIA-LOYALTY-CLOSEOUT-1 §1 — pos_customers_identity_uniq rejected the link: this person
    // already has a live customer row here, reached by a contact detail the duplicate-phone and
    // duplicate-email guards above did not match (they compare one field each; the identity matches
    // on email OR phone, so an existing row found by phone blocks a new row given only that email).
    //
    // THE CASHIER'S FLOW IS UNAFFECTED, DELIBERATELY. The customer row was already inserted and is
    // returned exactly as before — a 200 with the customer, same shape, same status. Refusing the
    // sale over loyalty bookkeeping would be the worse bug, and the row is a real, usable customer
    // that is merely unlinked. The duplicate is surfaced, not enforced: logged for the owner, and
    // echoed as loyalty_duplicate_of so a caller CAN offer "use the existing customer" later.
    logger.warn('pos/customers loyalty identity already held by another live customer', {
      businessId: bid, identityId: link.identityId, heldBy: link.heldByCustomerId,
    });
    return NextResponse.json({ customer, loyalty_duplicate_of: link.heldByCustomerId });
  }

  return NextResponse.json({ customer });
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const bid = await getBusinessId(supabase, user.id);
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 400 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const parsed = await validateBody(req, CustomerPatchBody);
  if ('error' in parsed) return parsed.error;
  const raw = parsed.data as Record<string, any>;
  const body: Record<string, any> = {};
  for (const k of CUSTOMER_PATCH_WRITABLE) if (k in raw) body[k] = raw[k];
  if (Object.keys(body).length === 0) return NextResponse.json({ error: 'No writable fields' }, { status: 400 });

  // CONSENT-COLLECTION-1: when an owner toggles a consent channel on the detail view, re-stamp
  // provenance (withdrawal as easy as giving) + keep the legacy marketing_consent flag in sync.
  const consentPatch: Record<string, unknown> = {};
  if ('sms_consent' in body || 'email_consent' in body) {
    const { data: cur } = await supabase.from('pos_customers')
      .select('sms_consent, email_consent').eq('id', id).eq('business_id', bid).maybeSingle();
    const newSms = 'sms_consent' in body ? !!body.sms_consent : !!cur?.sms_consent;
    const newEmail = 'email_consent' in body ? !!body.email_consent : !!cur?.email_consent;
    consentPatch.sms_consent = newSms;
    consentPatch.email_consent = newEmail;
    consentPatch.marketing_consent = newSms || newEmail;
    consentPatch.consent_captured_at = new Date().toISOString();
    consentPatch.consent_source = 'staff_update';
  }

  const { error } = await supabase
    .from('pos_customers')
    // SEC-4 — dual-write encrypted PII for any of email/phone/name/notes present in the update
    .update({ ...body, ...consentPatch, ...encryptCustomerPII(body, bid) })
    .eq('id', id)
    .eq('business_id', bid);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('pos/customers', _GET)
export const POST = withErrorCapture('pos/customers', _POST)
export const PATCH = withErrorCapture('pos/customers', _PATCH)
