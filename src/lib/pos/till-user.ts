// SCAM-FIX-1 P6 — the POS user logged in at this till (POSShell stores it in localStorage
// 'aria_pos_user'; the terminal already reads it the same way for served_by). Sent with refunds and
// voids so the audit row names the staff member; the server only records it after checking it is an
// active pos user of the business (tillStaffId). 'owner' / missing / unreadable → null.
export function currentTillUserId(): string | null {
  try {
    if (typeof window === 'undefined') return null
    const raw = window.localStorage.getItem('aria_pos_user')
    if (!raw) return null
    const u = JSON.parse(raw) as { id?: unknown }
    return typeof u.id === 'string' && u.id && u.id !== 'owner' ? u.id : null
  } catch { return null }
}

/**
 * STEAL-1 P1 — who is at this till, for crediting a new member. Unlike currentTillUserId (which folds
 * "owner" and "nobody" into null because refunds only need a staff id), this keeps them apart: an owner
 * at the till must never be mistaken for the one staff member who happens to be clocked in.
 */
export function currentTillPerson(): string | 'owner' | null {
  try {
    if (typeof window === 'undefined') return null
    const raw = window.localStorage.getItem('aria_pos_user')
    if (!raw) return null
    const u = JSON.parse(raw) as { id?: unknown }
    return typeof u.id === 'string' && u.id ? u.id : null
  } catch { return null }
}
