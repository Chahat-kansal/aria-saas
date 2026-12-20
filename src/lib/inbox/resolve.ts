/**
 * INBOX-1 — which BUSINESS an inbound customer message belongs to. A message is never filed against a
 * business it cannot be tied to: an unmatched message is dropped (logged), never guessed.
 *
 *   SMS      → the business whose inbox settings hold that ClickSend number (`to`); else, when the
 *              sender is a customer of EXACTLY ONE business, that business (a reply to its own text).
 *   email    → the business whose inbox address is in To/Cc.
 *   WhatsApp → the business whose inbox settings hold that Meta phone_number_id.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { toE164AU, normaliseCustomerPhone } from '@/lib/phone'
import { AGENT_TYPES } from './types'

async function byConfig(field: 'sms_number' | 'email_address' | 'wa_phone_number_id', values: string[]): Promise<string | null> {
  const vals = [...new Set(values.filter(Boolean))]
  if (!vals.length) return null
  const { data, error } = await supabaseAdmin.from('agent_settings').select('business_id')
    .eq('agent_type', AGENT_TYPES.settings).in(`config->>${field}`, vals).limit(2)
  if (error) throw new Error('inbox routing lookup failed: ' + error.message)
  const ids = [...new Set((data ?? []).map(r => r.business_id as string))]
  if (ids.length > 1) { console.error(`[inbox] ${field} is set on more than one business — not routing`); return null }
  return ids[0] ?? null
}

export async function businessForSms(to: string | null, from: string): Promise<string | null> {
  if (to) {
    const hit = await byConfig('sms_number', [toE164AU(to) ?? '', to.trim()])
    if (hit) return hit
  }
  const phone = normaliseCustomerPhone(from)
  if (!phone) return null
  const { data, error } = await supabaseAdmin.from('pos_customers').select('business_id').eq('phone', phone).is('deleted_at', null).limit(5)
  if (error) throw new Error('inbox sms routing failed: ' + error.message)
  const ids = [...new Set((data ?? []).map(r => r.business_id as string).filter(Boolean))]
  return ids.length === 1 ? ids[0] : null // a customer of two businesses on a shared number is ambiguous — never guess
}

export async function businessForEmail(recipients: string[]): Promise<string | null> {
  const addrs = recipients.map(r => (r.match(/<([^>]+)>/)?.[1] ?? r).trim().toLowerCase()).filter(r => r.includes('@'))
  return byConfig('email_address', addrs)
}

export async function businessForWhatsApp(phoneNumberId: string | null): Promise<string | null> {
  return phoneNumberId ? byConfig('wa_phone_number_id', [phoneNumberId]) : null
}
