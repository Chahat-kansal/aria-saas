// SCAM-FIX-1 P3 — the ONE reader of "money that actually landed in the bank" (bank_transactions
// credits) for a date window. Extracted from SCAM-2's daily money check (daily-money-check-run.ts),
// which now calls this, so the reconciliation agent and the money check cannot drift apart.
//
// Unknown is a first-class answer: no active bank connection, or a feed that has not yet reached the
// end of the window, is `unknown` with a reason — never 0, never the till's card total.
// Read errors THROW (callers decide whether that is fatal).

import { allRows } from '@/lib/pos/read-all'
import type { SupabaseClient } from '@supabase/supabase-js'

export type BankCredits =
  | { state: 'known'; value: number; from: string; to: string }
  | { state: 'unknown'; reason: string }

export async function readBankCredits(sb: SupabaseClient, businessId: string, from: string, to: string): Promise<BankCredits> {
  const { data: conns, error: cErr } = await sb.from('basiq_connections').select('id')
    .eq('business_id', businessId).eq('status', 'active').limit(1)
  if (cErr) throw new Error('[bank-credits] bank connection read failed: ' + cErr.message)
  if (!conns || conns.length === 0) return { state: 'unknown', reason: 'not connected (no bank feed).' }

  const { data: latest, error: lErr } = await sb.from('bank_transactions').select('transaction_date')
    .eq('business_id', businessId).order('transaction_date', { ascending: false }).limit(1)
  if (lErr) throw new Error('[bank-credits] bank freshness read failed: ' + lErr.message)
  const newest = (latest ?? [])[0]?.transaction_date as string | undefined
  if (!newest || newest < to) {
    return { state: 'unknown', reason: `the bank feed has nothing after ${newest ?? 'no date'}, so ${from}–${to} cannot be checked yet.` }
  }

  const { data: tx, error: tErr } = await allRows(sb.from('bank_transactions').select('amount, direction')
    .eq('business_id', businessId).gte('transaction_date', from).lte('transaction_date', to).order('id'))
  if (tErr) throw new Error('[bank-credits] bank read failed: ' + tErr.message)
  let credits = 0
  for (const t of (tx ?? []) as Array<{ amount: unknown; direction: string | null }>) {
    const amt = Number(t.amount) || 0
    const dir = t.direction
    if (dir === 'credit' || (dir == null && amt > 0)) credits += Math.abs(amt)
  }
  return { state: 'known', value: Math.round(credits * 100) / 100, from, to }
}
