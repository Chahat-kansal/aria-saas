/**
 * TEAM-1 — certificates a person brings with them (RSA, food safety, first aid) and ones earned in Aria's training, as one
 * list with one expiry rule. Files go in the private aria-files bucket and are only ever opened through a short-lived link.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ymdDiffDays } from '@/lib/date-au'

export const DOC_TYPES = { rsa: 'RSA', food_safety: 'Food safety', first_aid: 'First aid', working_with_children: 'Working with children', drivers_licence: "Driver's licence", other: 'Other' } as const
export type DocType = keyof typeof DOC_TYPES
export const EXPIRY_WARN_DAYS = 30
export const BUCKET = 'aria-files'
export const docPath = (businessId: string, staffId: string, id: string) => `staff-docs/${businessId}/${staffId}/${id}`

export interface StaffDoc { id: string; staff_id: string; type: string; name: string; expiry: string | null; has_file: boolean; checked: boolean; source: 'brought' | 'aria' }
export type ExpiryState = 'expired' | 'soon' | 'ok' | 'none'

export function expiryState(expiry: string | null, today: string): { state: ExpiryState; words: string } {
  if (!expiry) return { state: 'none', words: 'No expiry date' }
  const d = ymdDiffDays(today, expiry.slice(0, 10))
  if (d < 0) return { state: 'expired', words: d === -1 ? 'Expired yesterday' : `Expired ${-d} days ago` }
  if (d === 0) return { state: 'soon', words: 'Expires today' }
  return { state: d <= EXPIRY_WARN_DAYS ? 'soon' : 'ok', words: d === 1 ? 'Expires tomorrow' : `Expires in ${d} days` }
}

export async function loadStaffDocs(businessId: string, staffId?: string): Promise<StaffDoc[]> {
  let a = supabaseAdmin.from('staff_documents').select('id,staff_id,document_type,document_name,file_url,expiry_date,is_verified,uploaded_at').eq('business_id', businessId)
  let b = supabaseAdmin.from('training_certificates').select('id,staff_member_id,course_title,cert_number,expires_at').eq('business_id', businessId)
  if (staffId) { a = a.eq('staff_id', staffId); b = b.eq('staff_member_id', staffId) }
  const [docs, certs] = await Promise.all([a.order('uploaded_at', { ascending: false }), b])
  if (docs.error) throw new Error('staff_documents read failed: ' + docs.error.message)
  if (certs.error) throw new Error('training_certificates read failed: ' + certs.error.message)
  const s = (v: unknown) => (v == null ? null : String(v))
  return [
    ...((docs.data ?? []) as Array<Record<string, unknown>>).map(d => ({ id: String(d.id), staff_id: String(d.staff_id), type: String(d.document_type), name: String(d.document_name), expiry: s(d.expiry_date), has_file: !!d.file_url, checked: d.is_verified === true, source: 'brought' as const })),
    ...((certs.data ?? []) as Array<Record<string, unknown>>).map(c => ({ id: String(c.id), staff_id: String(c.staff_member_id), type: 'training', name: String(c.course_title ?? 'Training certificate'), expiry: s(c.expires_at)?.slice(0, 10) ?? null, has_file: false, checked: true, source: 'aria' as const })),
  ]
}

/** A renewed certificate replaces the old one of the same kind, so an expired RSA beside a current one is not a problem. */
export function currentDocs(docs: StaffDoc[]): StaffDoc[] {
  const best = new Map<string, StaffDoc>()
  for (const d of docs) {
    const k = d.staff_id + '|' + (d.type === 'other' || d.type === 'training' ? d.type + d.name.toLowerCase() : d.type), prev = best.get(k)
    if (!prev || (d.expiry ?? '9999') > (prev.expiry ?? '9999')) best.set(k, d)
  }
  return [...best.values()]
}
