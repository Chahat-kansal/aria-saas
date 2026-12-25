import type { SupabaseClient } from '@supabase/supabase-js';

export type AuditAction =
  | 'visa_client.viewed'
  | 'visa_client.created'
  | 'visa_client.updated'
  | 'visa_client.deleted'
  | 'visa_document.uploaded'
  | 'visa_document.downloaded'
  | 'visa_document.deleted'
  | 'business.switched'
  | 'auth.login'
  | 'auth.logout'
  | 'data.exported'
  | 'data.deletion_requested'
  // SCAM-3 (19 Dec 2026) — the owner's own sign-ins, seen from the dashboard. Watch-only.
  | 'auth.session_seen'
  | 'security.new_sign_in_alert'
  // SCAM-5 — an export that tripped the alarm (large, or outside trading hours).
  | 'security.export_alert'
  // SCAM-QW1 — a "pause before you pay" check ran. METADATA ONLY: never the pasted content.
  | 'security.scam_check'
  // SCAM-QW3 — the owner ticked a step of the "I've been scammed" guide (timestamped record).
  | 'security.scam_incident_step'
  // AUTH-HARDEN-1 — sign-in hardening. Each records server-verified state, never a client claim.
  | 'security.mfa_changed'
  | 'security.passkey_changed'
  | 'security.step_up'
  | 'security.signed_out_others'
  | 'security.not_me'
  // PARITY-14+15 — owner settings changes (no CHECK on audit_logs.action; read 21 Dec 2026).
  // TEAM-7 — the owner added or changed the account wages are paid from. No bank details in metadata.
  | 'settings.business_bank_changed'
  // TEAM-2 — the owner's yes or no to a staff member's new bank account, super fund or tax form. No account number in metadata.
  | 'staff.money_details_decided'
  | 'settings.capabilities_changed'
  | 'settings.retention_changed'
  | 'settings.supplier_site_saved'
  | 'settings.supplier_site_permission'
  // TEAM-3 — what the owner lets a manager do, and every time a manager uses it (who and when).
  | 'team.permission_changed'
  | 'team.permission_used'
  // TEAM-3 — early pay: the owner's switch and limits, and each approve, decline or paid.
  | 'team.early_pay_settings'
  | 'team.early_pay_decided'
  | 'team.pay_items_changed'
  // TEAM-3 — onboarding and hiring: paperwork sent, signed, checked; each step an applicant is moved to, by whom.
  | 'team.onboarding'
  | 'team.document_signed'
  | 'team.hiring'
  | 'team.roster_rules_changed'
  | 'team.auto_roster_changed'
  // TEAM-5 — a week's roster changed: one line per change, and who made it (roster-history.ts).
  | 'team.roster_changed'
  | 'team.swap_by_rule'
  | 'team.staff_imported'
  | 'team.paused'
  | 'team.pay_changed'
  // TEAM-3 — someone left: their last day, how it ended and who ended it (Fair Work asks for both on record).
  | 'team.left'
  // TEAM-2 — a handbook page written or changed, and a recipe signed off or undone.
  | 'team.handbook'
  | 'team.sign_off'
  // An invoice sent to Xero, with Xero's own id: read back so the same invoice is never sent twice.
  | 'invoice.sent_to_xero';

interface AuditEventParams {
  businessId: string;
  userId: string | null;
  action: AuditAction;
  resourceType: string;
  resourceId?: string;
  request?: Request;
  metadata?: Record<string, unknown>;
}

export async function logAuditEvent(
  supabase: SupabaseClient,
  params: AuditEventParams
): Promise<{ error: string | null }> {
  const { businessId, userId, action, resourceType, resourceId, request, metadata } = params;

  const ipAddress = request
    ? (request.headers.get('x-forwarded-for')?.split(',')[0].trim() ??
       request.headers.get('x-real-ip') ??
       null)
    : null;

  const userAgent = request ? request.headers.get('user-agent') : null;

  // SCAM-2 — the insert's { error } used to be discarded (RULE 7). It is now logged and RETURNED,
  // still never thrown: audit logging must never crash the main operation. Existing callers that
  // ignore the return value behave exactly as before.
  try {
    const { error } = await supabase.from('audit_logs').insert({
      business_id: businessId,
      user_id: userId,
      action,
      resource_type: resourceType,
      resource_id: resourceId ?? null,
      ip_address: ipAddress,
      user_agent: userAgent,
      metadata: metadata ?? {},
    });
    if (error) {
      console.error('[logAuditEvent] insert failed', action, error.message);
      return { error: error.message };
    }
    return { error: null };
  } catch (err) {
    // Audit logging must never crash the main operation
    return { error: err instanceof Error ? err.message : String(err) };
  }
}