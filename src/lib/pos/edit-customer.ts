import { normaliseCustomerPhone } from '@/lib/phone'

/** FEAT-186 — the rules of the Edit customer form (components/pos/EditCustomer.tsx). */
export interface EditableCustomer { id: string; name: string; phone: string | null; email: string | null }
/** What to send, or what is wrong. Pure. */
export function customerChange(was: EditableCustomer, now: { name: string; phone: string; email: string }): { patch: Record<string, string | null> } | { error: string } {
  const name = now.name.replace(/\s+/g, ' ').trim(), phone = normaliseCustomerPhone(now.phone), email = now.email.trim()
  if (!name) return { error: 'A customer needs a name.' }
  if (phone && phone.replace(/\D/g, '').length < 8) return { error: 'That phone number looks too short.' }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { error: 'Check the email address.' }
  const patch: Record<string, string | null> = {}
  if (name !== was.name) patch.name = name
  if (phone !== normaliseCustomerPhone(was.phone)) patch.phone = phone || null
  if (email !== (was.email ?? '')) patch.email = email || null
  return { patch }
}
export const saveProblem = (raw: string) => (/phone.*(uniq|duplicate)|duplicate.*phone/i.test(raw) ? 'Another customer already has this phone number.' : /duplicate|uniq/i.test(raw) ? 'Another customer already has these details.' : 'That was not saved. Please try again.')
