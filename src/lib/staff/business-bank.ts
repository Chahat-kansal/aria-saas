/**
 * TEAM-7 (bar 29) — the business's own bank account, for the bank file. Server only; the caller has checked for the owner.
 *
 * It lives in business_bank_details (docs/aria/ddl-pack/25_business_bank.sql, applied 26 Dec 2026). If the table is not there, reads answer `ready: false`
 * and everything says so. The full account number is read in ONE place, bankForFile, and never goes in an answer, a log line or
 * the audit record. A database error is reported by its code only, because its details can repeat the row.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import type { AbaBusiness } from './payroll'

export const NOT_READY = 'Saving your business’s own bank account is not switched on yet. Until it is, pay your team from your own online banking.'
export interface BankShown { bsb: string; account_last3: string | null; account_name: string; bank_code: string; apca_user_id: string }
export interface BankTyped { bsb: string; account_number: string; account_name: string; bank_code: string; apca_user_id: string }
type Err = { code?: string; message: string } | null

const missing = (e: NonNullable<Err>) => e.code === '42P01' || e.code === 'PGRST205' || /business_bank_details.*(does not exist|schema cache)/i.test(e.message)
const fail = (e: NonNullable<Err>, doing: string) => new Error(`business bank account could not be ${doing} (${e.code ?? 'no code'})`)

/** What the form may show: everything but the number itself. */
export async function bankShown(businessId: string): Promise<{ ready: boolean; bank: BankShown | null }> {
  const { data, error } = await supabaseAdmin.from('business_bank_details').select('bsb, account_last3, account_name, bank_code, apca_user_id').eq('business_id', businessId).maybeSingle()
  if (error) { if (missing(error)) return { ready: false, bank: null }; throw fail(error, 'read') }
  const b = data as BankShown | null
  // Named one by one, so the full number cannot come along whatever the read hands back.
  return { ready: true, bank: b ? { bsb: b.bsb, account_last3: b.account_last3 ?? null, account_name: b.account_name, bank_code: b.bank_code, apca_user_id: b.apca_user_id } : null }
}

/** For the bank file only. Empty when there is none, and then the file refuses in words. */
export async function bankForFile(businessId: string): Promise<Pick<AbaBusiness, 'bank_bsb' | 'bank_account' | 'bank_code' | 'bank_apca_user_id'>> {
  const { data, error } = await supabaseAdmin.from('business_bank_details').select('bsb, account_number, bank_code, apca_user_id').eq('business_id', businessId).maybeSingle()
  if (error && !missing(error)) throw fail(error, 'read')
  const b = (error ? null : data) as { bsb: string; account_number: string; bank_code: string; apca_user_id: string } | null
  return { bank_bsb: b?.bsb ?? null, bank_account: b?.account_number ?? null, bank_code: b?.bank_code ?? null, bank_apca_user_id: b?.apca_user_id ?? null }
}

/** Tidies what was typed. `why` is the sentence for the owner; it never repeats a number. */
export function checkBank(v: Record<string, unknown>): { bank: BankTyped } | { why: string } {
  const digits = (x: unknown) => String(x ?? '').replace(/[\s-]/g, ''), bsb = digits(v.bsb), account_number = digits(v.account_number), apca_user_id = digits(v.apca_user_id)
  const account_name = String(v.account_name ?? '').replace(/\s+/g, ' ').trim(), bank_code = String(v.bank_code ?? '').trim().toUpperCase()
  if (!/^\d{6}$/.test(bsb)) return { why: 'The BSB must be 6 digits.' }
  if (!/^\d{1,9}$/.test(account_number) || Number(account_number) === 0) return { why: 'The account number must be 1 to 9 digits.' }
  if (!account_name || account_name.length > 32) return { why: 'Give the name on the account, up to 32 letters.' }
  if (!/^[A-Z]{3}$/.test(bank_code)) return { why: 'The bank’s code is 3 letters. Your bank can tell you.' }
  if (!/^\d{6}$/.test(apca_user_id)) return { why: 'The Direct Entry user ID is 6 digits. Your bank gives it to you.' }
  return { bank: { bsb, account_number, account_name, bank_code, apca_user_id } }
}

/** The change is recorded first (who and when, no number); if it cannot be, nothing is saved. */
export async function saveBank(businessId: string, userId: string, bank: BankTyped, request?: Request): Promise<{ ok: true } | { refused: string; status: number }> {
  const now = await bankShown(businessId)
  if (!now.ready) return { refused: NOT_READY, status: 409 }
  const logged = await logAuditEvent(supabaseAdmin, { businessId, userId, action: 'settings.business_bank_changed', resourceType: 'business_bank_details', request, metadata: { first_time: !now.bank } })
  if (logged.error) return { refused: 'This could not be recorded, so it was not saved. Try again.', status: 500 }
  const { error } = await supabaseAdmin.from('business_bank_details').upsert({ business_id: businessId, ...bank, updated_by: userId, updated_at: new Date().toISOString() }, { onConflict: 'business_id' })
  if (error) { console.error('[business-bank]', fail(error, 'saved').message); return { refused: 'Your bank account was not saved. Try again.', status: 500 } }
  return { ok: true }
}
