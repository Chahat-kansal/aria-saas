// AUTH-HARDEN-1 P3 — "is this write changing where money goes?" Pure, so it is tested alone.
//
// Payroll pays staff into the bank account on their record. Changing it is the classic
// payroll-diversion move (staff "updates their details" by email; a stolen session edits the BSB),
// so a CHANGE to these fields needs a fresh step-up. Re-saving the same values does not — the staff
// profile form re-sends every field on every save, and asking for a passkey to fix a typo in a
// phone number would teach owners to click through the prompt.

export const BANK_FIELDS = ['bank_bsb', 'bank_account_number', 'bank_account_name', 'bank_account'] as const

function norm(v: unknown): string | null {
  if (v === undefined || v === null) return null
  const s = String(v).replace(/\s+/g, '').trim()
  return s === '' ? null : s
}

/** True when `body` would change any bank field on `existing`. Fields absent from body are untouched. */
export function changesBankDetails(
  existing: Record<string, unknown> | null | undefined,
  body: Record<string, unknown>,
  fields: readonly string[] = BANK_FIELDS,
): boolean {
  // `fields`: only the bank fields the calling route actually WRITES — a field it ignores cannot
  // move money, so it must not trigger a prompt.
  for (const f of fields) {
    if (!(f in body)) continue
    if (norm(body[f]) !== norm(existing?.[f])) return true
  }
  return false
}
