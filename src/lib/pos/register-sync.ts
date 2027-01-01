/**
 * M62 — a register opened or closed with no signal, arriving later. What the server says about it, in one place.
 * Client-safe types; the server parts load what they need when called.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)

/** When it happened, by the till's clock. A clock that is ahead, or a time that is no time, is not believed. */
export function deviceTime(v: unknown, now = Date.now()): string {
  const t = typeof v === 'string' ? Date.parse(v) : NaN
  return Number.isNaN(t) || t > now + 5 * 60_000 ? new Date(now).toISOString() : new Date(t).toISOString()
}

export interface OpenElsewhere { code: 'open_elsewhere'; open_session: { id: string; opened_at: string | null; opening_float: number } }
export const openElsewhere = (s: { id: string; opened_at: string | null; opening_float: number | string | null }): OpenElsewhere =>
  ({ code: 'open_elsewhere', open_session: { id: s.id, opened_at: s.opened_at, opening_float: Number(s.opening_float) || 0 } })

export interface ClosedRow { id: string; closed_at: string | null; closed_by?: string | null; actual_cash_cents?: number | null; expected_cash_cents?: number | null; variance_cents?: number | null }
export interface ClosedElsewhere { error: string; code: 'closed_elsewhere'; closed_session: Omit<ClosedRow, 'closed_by'> }
export const closedElsewhere = (s: ClosedRow): ClosedElsewhere => ({
  error: 'This register was already closed. Nothing was changed.', code: 'closed_elsewhere',
  closed_session: { id: s.id, closed_at: s.closed_at, actual_cash_cents: s.actual_cash_cents ?? null, expected_cash_cents: s.expected_cash_cents ?? null, variance_cents: s.variance_cents ?? null },
})

/** The till sends the moment it was closed, to the thousandth of a second. The same moment and the same count is the same close. */
export const isOwnClose = (s: ClosedRow, closedAt: unknown, body: { closed_at?: unknown; closing_float?: unknown }): boolean =>
  typeof body.closed_at === 'string' && !!s.closed_at && Date.parse(s.closed_at) === Date.parse(String(closedAt))
  && (body.closing_float === undefined || Math.round((Number(body.closing_float) || 0) * 100) === s.actual_cash_cents)

/** Sales that reached a register after it was closed: what the drawer should have held then, and what it should have held really. */
export interface LateForRegister { id: string; closed_at: string; counted_cents: number | null; expected_then_cents: number | null; expected_now_cents: number }

/** Null when the register is open, or when its figures already include everything. */
export async function lateForRegister(db: SupabaseClient, businessId: string, sessionId: string): Promise<LateForRegister | null> {
  const { data: s, error } = await db.from('pos_cash_sessions').select('id, status, opened_at, closed_at, opening_float, actual_cash_cents, expected_cash_cents, total_card_sales').eq('id', sessionId).eq('business_id', businessId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!s || s.status !== 'closed' || !s.closed_at) return null
  const { readTillMoney } = await import('@/lib/pos/till-money')
  const m = await readTillMoney(db, businessId, s), now = Math.round(m.expectedCash * 100)
  if (now === s.expected_cash_cents && Math.round(m.otherSales * 100) === Math.round((Number(s.total_card_sales) || 0) * 100)) return null
  return { id: s.id, closed_at: s.closed_at, counted_cents: s.actual_cash_cents ?? null, expected_then_cents: s.expected_cash_cents ?? null, expected_now_cents: now }
}

/** The manager whose PIN was just typed, if they belong to this shop and may close the register. */
export async function managerWhoMay(db: SupabaseClient, businessId: string, token: unknown, what: 'close' | 'drawer' = 'close'): Promise<string | null> {
  if (typeof token !== 'string' || !token) return null
  const { verifyManagerToken } = await import('@/lib/pos/manager-token')
  const { getPosUser, resolvePermissions, checkFlag } = await import('@/lib/pos/check-permission')
  const id = verifyManagerToken(token)
  const user = id ? await getPosUser(db, id, businessId) : null
  return user && (what === 'drawer' ? user.permissions?.can_open_cash_drawer !== false : checkFlag(resolvePermissions(user), 'can_close_register')) ? id : null
}
