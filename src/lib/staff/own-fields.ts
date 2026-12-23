/**
 * TEAM-2 — the few things a staff member may set about themselves, kept in staff_members.custom_fields.
 *
 * A staff login cannot write its own staff_members row (STAFF-LOCK-1), so these go through a server route that has
 * already proved who is asking. Only the named key is touched: pay, bank and employment fields are other columns and are
 * never written from here. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'

export type OwnKey = 'notices' | 'clock_consent' | 'kiosk_pin' | 'tour'

export async function readOwnFields(businessId: string, staffId: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin.from('staff_members').select('custom_fields').eq('id', staffId).eq('business_id', businessId).maybeSingle()
  if (error) throw new Error('staff_members read failed: ' + error.message)
  const c = (data as { custom_fields?: unknown } | null)?.custom_fields
  return c && typeof c === 'object' && !Array.isArray(c) ? (c as Record<string, unknown>) : {}
}

/** Sets one key, leaving every other key as it was. */
export async function saveOwnField(businessId: string, staffId: string, key: OwnKey, value: unknown): Promise<string | null> {
  const now = await readOwnFields(businessId, staffId)
  const { data, error } = await supabaseAdmin.from('staff_members').update({ custom_fields: { ...now, [key]: value }, updated_at: new Date().toISOString() }).eq('id', staffId).eq('business_id', businessId).select('id')
  if (error) return error.message
  return (data ?? []).length ? null : 'Your staff record was not found.'
}
