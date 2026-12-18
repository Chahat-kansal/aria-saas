import type { SupabaseClient } from '@supabase/supabase-js'
import { createDecision } from '@/lib/decisions/createDecision'
import { getRevenueSnapshot } from '@/lib/aria/revenue-snapshot'
import { addDaysYmd, todayAEST, toAESTStart, toAESTEnd } from '@/lib/date-au'
import { formatWindow } from '@/lib/aria/figure-receipt'
import {
  BANK_SETTLE_DAYS, buildMoneyCheckCard, MONEY_CHECK_KIND, runMoneyCheck,
  type MoneyCheckResult, type SourceState, type TillFigures,
} from './daily-money-check'

// SCAM-2 — the runner. READ ONLY except ONE pending aria_autopilot_actions row via createDecision
// when two connected sources disagree. Rides the existing daily reconciliation cron (dispatch h20),
// AFTER the ReconciliationAgent has written yesterday's daily_reconciliations row (whose tender split
// is reused here rather than recomputed). No LLM call (RULE 11).
//
// ⚠ daily_reconciliations.bank_deposits_total is NOT read: the agent sets it to the POS card total
// when a Basiq connection exists ("approximation") and to 0 when none does — neither is a bank
// figure. The bank side here reads bank_transactions directly.

export interface MoneyCheckRun {
  day: string
  bankDay: string
  result: MoneyCheckResult
  proposed: boolean
  decisionId: string | null
  skipped?: 'already_raised' | 'nothing_to_raise'
}

type ReconRow = { pos_sales_total: number | null; pos_cash_total: number | null; pos_card_total: number | null; pos_other_total: number | null; created_at: string | null }

async function loadRecon(sb: SupabaseClient, businessId: string, day: string): Promise<ReconRow | null> {
  const { data, error } = await sb.from('daily_reconciliations')
    .select('pos_sales_total, pos_cash_total, pos_card_total, pos_other_total, created_at')
    .eq('business_id', businessId).eq('recon_date', day).limit(1)
  if (error) throw new Error('[money-check] reconciliation read failed: ' + error.message)
  return ((data ?? [])[0] as ReconRow | undefined) ?? null
}

const num = (x: unknown): number | null => (x == null || !Number.isFinite(Number(x)) ? null : Number(x))

export async function runDailyMoneyCheck(sb: SupabaseClient, businessId: string, tz: string, now: Date = new Date()): Promise<MoneyCheckRun> {
  const today = todayAEST(tz)
  const day = addDaysYmd(today, -1)
  const bankDay = addDaysYmd(today, -(BANK_SETTLE_DAYS + 1))
  const computedAt = now.toISOString()
  const dayWindow = (d: string) => formatWindow(toAESTStart(d, tz), toAESTEnd(d, tz), { tz }) ?? d

  // ── Till (canonical revenue helper; tender split from the agent's row for the same day) ──────
  let till: SourceState<TillFigures>
  try {
    const snap = await getRevenueSnapshot(businessId, day)
    const recon = await loadRecon(sb, businessId, day)
    till = {
      state: 'known',
      value: {
        total: snap.revenue,
        cash: recon ? num(recon.pos_cash_total) : null,
        card: recon ? num(recon.pos_card_total) : null,
        other: recon ? num(recon.pos_other_total) : null,
      },
      receipt: { source: 'pos_sales · status completed', window: formatWindow(snap.window_start, snap.window_end) ?? day, computedAt: snap.computed_at, kind: 'money' },
    }
  } catch (e) {
    till = { state: 'unknown', reason: 'till takings could not be read (' + (e as Error).message + ').' }
  }

  // ── Card takings on the older bank day ───────────────────────────────────────────────────────
  const bankRecon = await loadRecon(sb, businessId, bankDay)
  const bankCard = bankRecon ? num(bankRecon.pos_card_total) : null
  const bankTillCard: SourceState<number> = bankCard == null
    ? { state: 'unknown', reason: `the card/cash split for ${bankDay} was not recorded.` }
    : { state: 'known', value: bankCard, receipt: { source: 'daily_reconciliations · pos_card_total', window: dayWindow(bankDay), computedAt: bankRecon?.created_at ?? computedAt, kind: 'money' } }

  // ── Bank ─────────────────────────────────────────────────────────────────────────────────────
  let bank: SourceState<number>
  const { data: conns, error: cErr } = await sb.from('basiq_connections').select('id')
    .eq('business_id', businessId).eq('status', 'active').limit(1)
  if (cErr) throw new Error('[money-check] bank connection read failed: ' + cErr.message)
  const from = addDaysYmd(bankDay, 1)
  const to = addDaysYmd(bankDay, BANK_SETTLE_DAYS)
  if (!conns || conns.length === 0) {
    bank = { state: 'unknown', reason: 'not connected (no bank feed).' }
  } else {
    const { data: latest, error: lErr } = await sb.from('bank_transactions').select('transaction_date')
      .eq('business_id', businessId).order('transaction_date', { ascending: false }).limit(1)
    if (lErr) throw new Error('[money-check] bank freshness read failed: ' + lErr.message)
    const newest = (latest ?? [])[0]?.transaction_date as string | undefined
    if (!newest || newest < to) {
      bank = { state: 'unknown', reason: `the bank feed has nothing after ${newest ?? 'no date'}, so ${from}–${to} cannot be checked yet.` }
    } else {
      const { data: tx, error: tErr } = await sb.from('bank_transactions').select('amount, direction')
        .eq('business_id', businessId).gte('transaction_date', from).lte('transaction_date', to).limit(10000)
      if (tErr) throw new Error('[money-check] bank read failed: ' + tErr.message)
      let credits = 0
      for (const t of tx ?? []) {
        const amt = Number(t.amount) || 0
        const dir = t.direction as string | null
        if (dir === 'credit' || (dir == null && amt > 0)) credits += Math.abs(amt)
      }
      bank = { state: 'known', value: Math.round(credits * 100) / 100, receipt: { source: 'bank_transactions · credits', window: `${from} – ${to}`, computedAt, kind: 'money' } }
    }
  }

  // ── Xero ─────────────────────────────────────────────────────────────────────────────────────
  let xero: SourceState<number>
  const { data: xc, error: xcErr } = await sb.from('pos_oauth_integrations').select('id')
    .eq('business_id', businessId).eq('integration_key', 'xero').eq('status', 'active').limit(1)
  if (xcErr) throw new Error('[money-check] Xero connection read failed: ' + xcErr.message)
  if (!xc || xc.length === 0) {
    xero = { state: 'unknown', reason: 'not connected.' }
  } else {
    const { data: hist, error: hErr } = await sb.from('xero_sync_history').select('total_sales, sent_at')
      .eq('business_id', businessId).eq('sync_date', day).limit(50)
    if (hErr) throw new Error('[money-check] Xero history read failed: ' + hErr.message)
    if (!hist || hist.length === 0) {
      xero = { state: 'unknown', reason: `${day} has not been sent to Xero yet.` }
    } else {
      let sent = 0
      for (const h of hist) sent += Number(h.total_sales) || 0
      xero = { state: 'known', value: Math.round(sent * 100) / 100, receipt: { source: 'xero_sync_history · total_sales', window: dayWindow(day), computedAt: (hist[0].sent_at as string | null) ?? computedAt, kind: 'money' } }
    }
  }

  const result = runMoneyCheck({ day, bankDay, till, bankTillCard, bank, xero })
  const card = buildMoneyCheckCard(day, result)
  if (!card) return { day, bankDay, result, proposed: false, decisionId: null, skipped: 'nothing_to_raise' }

  const { data: existing, error: exErr } = await sb.from('aria_autopilot_actions').select('id')
    .eq('business_id', businessId).eq('kind', MONEY_CHECK_KIND).eq('action_data->>day', day).limit(1)
  if (exErr) throw new Error('[money-check] dedupe read failed: ' + exErr.message)
  if (existing && existing.length > 0) return { day, bankDay, result, proposed: false, decisionId: null, skipped: 'already_raised' }

  const decisionId = await createDecision({
    business_id: businessId,
    domain: 'money',
    kind: MONEY_CHECK_KIND,
    title: card.title,
    subtitle: card.subtitle,
    payload: card.payload,
    aria_reason: card.aria_reason,
    priority: card.priority,
    category: 'security',
    agent_type: 'daily_money_check',
  })
  return { day, bankDay, result, proposed: decisionId != null, decisionId }
}
