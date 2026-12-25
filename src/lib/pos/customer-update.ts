import { encryptCustomerPII } from '@/lib/aria/customer-pii'

const EDITABLE = ['name', 'email', 'phone', 'tags', 'notes'] as const

/**
 * FIX-NINE-1 — what an edit on the customer page writes to pos_customers. Null when there is nothing to save.
 * The page has one Marketing switch; sends check sms_consent / email_consent, so the switch moves all three together
 * and stamps who recorded it, like the per-channel switches do (api/pos/customers).
 */
export function posCustomerUpdate(body: Record<string, unknown>, businessId: string, now = new Date()): Record<string, unknown> | null {
  const out: Record<string, unknown> = {}
  for (const k of EDITABLE) if (k in body) out[k] = body[k]
  if (typeof body.marketing_consent === 'boolean') {
    const on = body.marketing_consent
    Object.assign(out, { marketing_consent: on, sms_consent: on, email_consent: on, consent_captured_at: now.toISOString(), consent_source: 'staff_update' })
  }
  if (Object.keys(out).length === 0) return null
  const pii: Partial<Record<'email' | 'phone' | 'name' | 'notes', string | null>> = {}
  for (const f of ['email', 'phone', 'name', 'notes'] as const) if (f in body) pii[f] = body[f] as string | null
  return { ...out, ...encryptCustomerPII(pii, businessId), updated_at: now.toISOString() }
}
