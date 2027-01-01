/**
 * TEAM-2 — the few things a staff member may set about themselves, kept in staff_members.custom_fields.
 *
 * A staff login cannot write its own staff_members row (STAFF-LOCK-1), so these go through a server route that has
 * already proved who is asking. Only the named key is touched: pay, bank and employment fields are other columns and are
 * never written from here. Other screens keep things in the same json (the owner's HR settings), so a write only lands if
 * the row has not changed since it was read. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'

export type OwnKey = 'mood_week' | 'on_call' | 'notices' | 'clock_consent' | 'kiosk_pin' | 'tour' | 'bank_change' | 'super_change' | 'tax_form' | 'contact_history' | 'calendar' | 'wants' | 'pattern' | 'hr' | 'access' | 'years'

const obj = (c: unknown) => (c && typeof c === 'object' && !Array.isArray(c) ? (c as Record<string, unknown>) : {})
export async function readOwnFields(businessId: string, staffId: string): Promise<Record<string, unknown>> {
  const { data, error } = await supabaseAdmin.from('staff_members').select('custom_fields').eq('id', staffId).eq('business_id', businessId).maybeSingle()
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return obj((data as { custom_fields?: unknown } | null)?.custom_fields)
}

/**
 * Change this person's json and, in the same write, any columns the caller names. `change` sees what is stored now and
 * returns the new values, or a sentence saying why not. Tried again when somebody else wrote in between.
 */
export async function changeOwn(businessId: string, staffId: string, change: (now: Record<string, unknown>, row: Record<string, unknown>) => { json?: Partial<Record<OwnKey, unknown>>; columns?: Record<string, unknown> } | string, cols = ''): Promise<string | null> {
  for (let i = 0; i < 3; i++) {
    const { data, error } = await supabaseAdmin.from('staff_members').select('id,custom_fields,updated_at' + (cols ? ',' + cols : '')).eq('id', staffId).eq('business_id', businessId).maybeSingle()
    if (error) return error.message
    if (!data) return 'Your staff record was not found.'
    const row = data as unknown as Record<string, unknown>, now = obj(row.custom_fields), next = change(now, row)
    if (typeof next === 'string') return next
    let q = supabaseAdmin.from('staff_members').update({ ...(next.columns ?? {}), custom_fields: { ...now, ...(next.json ?? {}) }, updated_at: new Date().toISOString() }).eq('id', staffId).eq('business_id', businessId)
    q = row.updated_at ? q.eq('updated_at', row.updated_at as string) : q.is('updated_at', null)
    const { data: saved, error: e } = await q.select('id')
    if (e) return e.message
    if ((saved ?? []).length) return null
  }
  return 'That record changed while this was being saved. Please try again.'
}
/** Sets one key, leaving every other key as it was. */
export const saveOwnField = (businessId: string, staffId: string, key: OwnKey, value: unknown): Promise<string | null> => changeOwn(businessId, staffId, () => ({ json: { [key]: value } }))
