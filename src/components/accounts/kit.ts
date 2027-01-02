import type { CSSProperties } from 'react'
import type { Account, Standing } from '@/lib/accounts/rules'
/** What GET /api/pos/accounts answers. */
export interface AccountLine extends Account { id: string; name: string; phone: string | null; email: string | null; account_number: string | null; standing: Standing }
export interface AccountsAnswer { accounts: AccountLine[]; days: number; managers: boolean; may_change: boolean; owner: boolean }
export const C = { card: 'var(--bg-surface)', text: 'var(--text-primary)', muted: 'var(--text-secondary)', green: '#7FB897', red: '#ef4444', line: 'rgba(127,184,151,0.25)' }
export const field: CSSProperties = { width: '100%', boxSizing: 'border-box', minHeight: 44, padding: '8px 12px', borderRadius: 8, border: `1px solid ${C.line}`, background: 'transparent', color: C.text, fontSize: 16, fontFamily: 'inherit' }
export const btn = (main = false): CSSProperties => ({ minHeight: 44, padding: '8px 16px', borderRadius: 8, border: `1px solid ${main ? '#2D5240' : C.line}`, background: main ? '#2D5240' : 'transparent', color: main ? '#fff' : C.text, fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' })
/** "12.50" to 1250. null when it is not an amount. */
export const toCents = (s: string): number | null => { const n = Number(s.replace(/[$,\s]/g, '')); return s.trim() && Number.isFinite(n) ? Math.round(n * 100) : null }
