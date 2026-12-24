import { allRows, allRowsFor, orStop } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { payForSheets, type PaidSheet } from '@/lib/staff/rates-on-file'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { BaseAgent } from './base-agent'
import type { AgentType, AgentRunResult, AgentDecisionInput } from './types'
import { todayAEST, addDaysYmd, toAESTStart, toAESTEnd } from '@/lib/date-au'
import { readBankCredits } from '@/lib/pos/bank-credits'

// IQR outlier fence: flag values above Q3 + 1.5×IQR or z-score > 2.5
function iqrFence(values: number[]): { lo: number; hi: number; mean: number; stdDev: number } {
  if (values.length < 3) {
    const mean = values.length > 0 ? values.reduce((s, v) => s + v, 0) / values.length : 0
    return { lo: 0, hi: mean * 4, mean, stdDev: 0 }
  }
  const sorted = [...values].sort((a, b) => a - b)
  const q1 = sorted[Math.floor(sorted.length * 0.25)]
  const q3 = sorted[Math.floor(sorted.length * 0.75)]
  const iqr = q3 - q1
  const mean = values.reduce((s, v) => s + v, 0) / values.length
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(values.length - 1, 1)
  return { lo: q1 - 1.5 * iqr, hi: q3 + 1.5 * iqr, mean, stdDev: Math.sqrt(variance) }
}

export class ReconciliationAgent extends BaseAgent {
  type: AgentType = 'reconciliation'

  async run(business_id: string, targetDate?: Date): Promise<AgentRunResult> {
    const start = Date.now()
    const decisions: AgentDecisionInput[] = []
    const errors: Error[] = []

    // INTEL-COMPUTE-2 — was `new Date(Date.now() - 86400000)`, a UTC calendar-day "yesterday" that
    // drifts from the real AEST trading day for up to 10-11h of every 24 (worse during AEDT).
    const yesterday = targetDate ?? new Date(toAESTStart(addDaysYmd(todayAEST(), -1)))
    const dateStr = targetDate ? targetDate.toISOString().slice(0, 10) : addDaysYmd(todayAEST(), -1)

    try {
      const settings = await this.getSettings(business_id)
      if (!settings.enabled) return { decisions: [], errors: [], duration_ms: Date.now() - start }

      // STEP 1: Daily POS reconciliation
      const reconDecisions = await this.dailyReconciliation(business_id, yesterday, dateStr)
      decisions.push(...reconDecisions)

      // STEP 2: Supplier invoice matching — returns match-rate stats
      const matchStats = await this.matchSupplierInvoices(business_id)
      const matchRatePct = matchStats.total > 0
        ? Math.round((matchStats.matched / matchStats.total) * 1000) / 10
        : null

      // STEP 3: IQR/z-score anomaly detection on business_expenses
      const { decisions: anomalyDecisions, totalAnomalyValue } = await this.detectAnomalies(business_id)
      decisions.push(...anomalyDecisions)

      // STEP 3b: WIRE-4 — weekly cash-flow forecast (fills cash_flow_forecasts; daily via this cron)
      await this.generateCashFlowForecast(business_id)

      // Add reconciliation quality summary when there are match gaps or anomalies
      const totalValueAtRisk = matchStats.unmatchedValue + totalAnomalyValue
      if (totalValueAtRisk > 10 && matchStats.total > 0) {
        decisions.push({
          agent_type: 'reconciliation',
          business_id,
          decision_data: {
            action_type: 'reconciliation_quality',
            invoice_match_rate_pct: matchRatePct,
            matched_invoices: matchStats.matched,
            unmatched_invoices: matchStats.total - matchStats.matched,
            unmatched_invoice_value: Math.round(matchStats.unmatchedValue * 100) / 100,
            expense_anomaly_count: anomalyDecisions.length,
            expense_anomaly_value: Math.round(totalAnomalyValue * 100) / 100,
            total_value_at_risk: Math.round(totalValueAtRisk * 100) / 100,
          },
          reasoning: 'Invoice match rate: ' + (matchRatePct ?? 'N/A') + '%. Unmatched value: $' + matchStats.unmatchedValue.toFixed(0) + '. Expense anomalies: ' + anomalyDecisions.length + ' items totalling $' + totalAnomalyValue.toFixed(0) + ' above expected.',
          confidence_score: 0.9,
          projected_impact_cents: Math.round(totalValueAtRisk * 100),
          expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
          status: 'pending',
        })
      }

      // STEP 4: Monthly P&L — run on 1st of month for previous month
      const today = new Date()
      if (today.getDate() === 1) {
        const prevMonth = today.getMonth() === 0 ? 12 : today.getMonth()
        const prevYear = today.getMonth() === 0 ? today.getFullYear() - 1 : today.getFullYear()
        await this.generateMonthlyPL(business_id, prevMonth, prevYear)
      }

      // STEP 5: Quarter-end handover check
      await this.quarterEndCheck(business_id, settings.config)

      const saved = decisions.length > 0 ? await this.saveDecisions(decisions) : []
      const result: AgentRunResult = { decisions: saved, errors, duration_ms: Date.now() - start }
      await this.logRun(business_id, result)
      return result
    } catch (e) {
      errors.push(e instanceof Error ? e : new Error(String(e)))
    }

    const result: AgentRunResult = { decisions: [], errors, duration_ms: Date.now() - start }
    await this.logRun(business_id, result)
    return result
  }

  private async dailyReconciliation(business_id: string, date: Date, dateStr: string): Promise<AgentDecisionInput[]> {
    const decisions: AgentDecisionInput[] = []
    // INTEL-COMPUTE-2 — was a hardcoded UTC day boundary; toAESTStart/toAESTEnd give the real local
    // trading day, the same canonical boundary getRevenueSnapshot() uses.
    const dayStart = toAESTStart(dateStr)
    const dayEnd = toAESTEnd(dateStr)

    // POS sales totals for the day
    const { data: sales } = await orStop(allRows(supabaseAdmin
      .from('pos_sales')
      .select('id,total_amount,payment_method')
      .eq('business_id', business_id)
      .eq('status', 'completed') // INTEL-COMPUTE-2 — was neq('voided'), admitted draft/refunded
      .gte('created_at', dayStart)
      .lte('created_at', dayEnd).order('id')))

    const salesArr = sales ?? []
    const pos_sales_total = salesArr.reduce((s, r) => s + Number(r.total_amount ?? 0), 0)

    // WIRE-4 — split cash/card/other from pos_sale_payments (amount_cents = CENTS) for the day's
    // sales; fall back to the sale's payment_method when no itemised payment rows exist.
    const cardMethods = ['card', 'eftpos', 'credit', 'debit', 'visa', 'mastercard']
    let pos_cash_total = 0, pos_card_total = 0, pos_other_total = 0
    const saleIds = salesArr.map(r => String(r.id))
    let usedPayments = false
    if (saleIds.length) {
      const { data: pays } = await orStop(allRowsFor(saleIds, some => supabaseAdmin.from('pos_sale_payments').select('method,amount_cents').in('sale_id', some).order('id')))
      if (pays && pays.length) {
        usedPayments = true
        for (const p of pays) {
          const dollars = Number(p.amount_cents ?? 0) / 100
          const m = String(p.method).toLowerCase()
          if (m === 'cash') pos_cash_total += dollars
          else if (cardMethods.includes(m)) pos_card_total += dollars
          else pos_other_total += dollars
        }
      }
    }
    if (!usedPayments) {
      pos_cash_total = salesArr.filter(r => String(r.payment_method).toLowerCase() === 'cash').reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
      pos_card_total = salesArr.filter(r => cardMethods.includes(String(r.payment_method).toLowerCase())).reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
      pos_other_total = pos_sales_total - pos_cash_total - pos_card_total
    }

    // Cash-drawer variance from pos_cash_sessions closed that day (variance_cents = CENTS).
    const { data: cashSessions } = await supabaseAdmin
      .from('pos_cash_sessions').select('variance_cents,closed_at').eq('business_id', business_id)
      .gte('closed_at', dayStart).lte('closed_at', dayEnd)
    const drawerVarianceDollars = (cashSessions ?? []).reduce((s, c) => s + Number(c.variance_cents ?? 0) / 100, 0)
    const hadCashSession = (cashSessions ?? []).length > 0

    // SCAM-FIX-1 P3 — bank_deposits_total is now REAL bank credits dated this day (bank_transactions,
    // via the shared readBankCredits) when a bank feed covers it, else NULL = unknown. It used to be
    // set to pos_card_total when a Basiq connection existed ("approximation") and 0 when not — a
    // fabricated bank figure either way, and the variance below was computed against it, so a till
    // short could never show up as a bank short.
    //
    // The variance stays the cash-drawer variance (POS-side). Same-day bank credits vs same-day POS is
    // not a valid comparison — card settlement lands D+1..D+3 — and the honest bank-vs-till check is
    // SCAM-2's daily money check, which reads the settlement window.
    let bank_deposits_total: number | null = null
    let bank_data_source: 'basiq' | 'manual' | 'not_available' = 'not_available'
    try {
      const credits = await readBankCredits(supabaseAdmin, business_id, dateStr, dateStr)
      if (credits.state === 'known') { bank_deposits_total = credits.value; bank_data_source = 'basiq' }
    } catch (e) {
      console.error('[reconciliation] bank credits read failed — recorded as unknown:', (e as Error).message)
    }

    const variance_amount = drawerVarianceDollars
    const variance_pct = pos_sales_total > 0 ? Math.abs(variance_amount) / pos_sales_total * 100 : 0

    // SCAM-FIX-1 P3 — status values now match daily_reconciliations_status_check
    // (pending | reconciled | flagged | reviewed, read live 19 Dec 2026). The agent used to write
    // 'balanced' / 'variance', which the CHECK rejects — and the upsert error was never read — so
    // every day WITH a closed cash session silently failed to save: all 815 live rows are 'pending'.
    // 'reconciled' = was 'balanced', 'flagged' = was 'variance'. Readers accept both spellings.
    // With no cash session there is nothing reconciled (a same-day bank figure alone proves nothing).
    let status: 'reconciled' | 'flagged' | 'pending' = 'pending'
    if (!hadCashSession) status = 'pending'
    else if (Math.abs(variance_amount) < 5) status = 'reconciled'
    else status = 'flagged'

    // Upsert reconciliation row (no pos_sales_count column on this table).
    const { error: reconUpsertErr } = await supabaseAdmin.from('daily_reconciliations').upsert({
      business_id,
      recon_date: dateStr,
      pos_sales_total: Math.round(pos_sales_total * 100) / 100,
      pos_cash_total: Math.round(pos_cash_total * 100) / 100,
      pos_card_total: Math.round(pos_card_total * 100) / 100,
      pos_other_total: Math.round(pos_other_total * 100) / 100,
      bank_deposits_total: bank_deposits_total == null ? null : Math.round(bank_deposits_total * 100) / 100,
      bank_data_source,
      variance_amount: Math.round(variance_amount * 100) / 100,
      variance_pct: Math.round(variance_pct * 100) / 100,
      status,
      notes: hadCashSession ? `Cash-drawer variance $${drawerVarianceDollars.toFixed(2)} across ${(cashSessions ?? []).length} session(s).` : null,
      expected_settlement_date: bank_data_source !== 'not_available' ?
        new Date(date.getTime() + 2 * 86400000).toISOString().slice(0, 10) : null,
    }, { onConflict: 'business_id,recon_date' })
    if (reconUpsertErr) console.error('[reconciliation] daily_reconciliations upsert failed for ' + dateStr + ':', reconUpsertErr.message)

    // Create decision for significant variances
    if (status === 'flagged' && Math.abs(variance_amount) > 5) {
      const urgency = Math.abs(variance_amount) > 50 ? 'high' : 'normal'
      const explanation = await this.claudeReason({
        system: 'You analyse financial reconciliation variances and suggest explanations. Be concise.',
        user: 'POS total for ' + dateStr + ': $' + pos_sales_total.toFixed(2) + '. Bank credits that day: ' + (bank_deposits_total == null ? 'unknown (no bank feed covering this day)' : '$' + bank_deposits_total.toFixed(2)) + '. Cash-drawer variance: $' + variance_amount.toFixed(2) + '. Suggest 2-3 likely explanations.',
        maxTokens: 150,
        agent_key: 'reconciliation',
        role: 'analysis',
        business_id,
      })
      decisions.push({
        agent_type: 'reconciliation',
        business_id,
        decision_data: { date: dateStr, pos_total: pos_sales_total, bank_total: bank_deposits_total, bank_total_known: bank_deposits_total != null, variance: variance_amount },
        reasoning: 'Daily reconciliation variance detected: $' + Math.abs(variance_amount).toFixed(2) + '. ' + explanation,
        confidence_score: 0.9,
        projected_impact_cents: Math.round(Math.abs(variance_amount) * 100),
        expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
        status: urgency === 'high' ? 'pending' : 'pending',
      })
    }

    return decisions
  }

  private async matchSupplierInvoices(business_id: string): Promise<{ total: number; matched: number; unmatchedValue: number }> {
    const stats = { total: 0, matched: 0, unmatchedValue: 0 }
    const { data: invoices, error } = await supabaseAdmin
      .from('supplier_invoices')
      .select('id,supplier_name,total,invoice_number,invoice_date,status')
      .eq('business_id', business_id)
      .in('status', ['pending', 'overdue']) // the table has no 'received' or reconciled_at: not yet paid = still to check
      .limit(50)
    if (error) {
      console.error('[reconciliation] supplier invoices read failed:', error.message)
      return stats
    }

    stats.total = (invoices ?? []).length

    for (const invoice of invoices ?? []) {
      try {
        const invDate = new Date(String(invoice.invoice_date))
        const daysRange = 7 * 86400000
        const { data: matchingPOs } = await orStop(allRows(supabaseAdmin
          .from('pos_purchase_orders')
          .select('id,total,created_at,pos_suppliers(name)')
          .eq('business_id', business_id)
          .eq('status', 'received')
          .gte('created_at', new Date(invDate.getTime() - daysRange).toISOString())
          .lte('created_at', new Date(invDate.getTime() + daysRange).toISOString()).order('id')))

        const invTotal = Number(invoice.total)
        const match = (matchingPOs ?? []).find(po => {
          const poTotal = Number(po.total)
          const nameSimilar = String((po.pos_suppliers as { name?: string } | null)?.name ?? '').toLowerCase().includes(String(invoice.supplier_name).toLowerCase().split(' ')[0])
          const amountClose = Math.abs(poTotal - invTotal) / Math.max(invTotal, 1) < 0.02
          return nameSimilar && amountClose
        })

        if (match) {
          stats.matched++
        } else {
          stats.unmatchedValue += invTotal
          const description = 'Unmatched invoice ' + (invoice.invoice_number ? String(invoice.invoice_number) + ' ' : '') + 'from ' + String(invoice.supplier_name) + ' for $' + invTotal.toFixed(2)
          // Runs nightly over the same unpaid invoices: raise each one once.
          const { data: raised, error: raisedErr } = await supabaseAdmin.from('expense_anomalies').select('id')
            .eq('business_id', business_id).eq('source', 'supplier_invoice').eq('expense_description', description).limit(1).maybeSingle()
          if (raisedErr) { console.error('[reconciliation] anomaly lookup failed:', raisedErr.message); continue }
          if (raised) continue
          const { error: anomErr } = await supabaseAdmin.from('expense_anomalies').insert({
            business_id,
            source: 'supplier_invoice',
            expense_category: 'supplier',
            expense_description: description,
            amount: invTotal,
            possible_causes: ['Missing purchase order', 'Phantom delivery', 'Invoice from unrecognised supplier', 'Duplicate invoice'],
            status: 'open',
          })
          if (anomErr) console.error('[reconciliation] unmatched invoice not recorded:', anomErr.message)
        }
      } catch { /* per-invoice non-fatal */ }
    }
    return stats
  }

  private async detectAnomalies(business_id: string): Promise<{ decisions: AgentDecisionInput[]; totalAnomalyValue: number }> {
    const decisions: AgentDecisionInput[] = []
    let totalAnomalyValue = 0
    const d90 = new Date(Date.now() - 90 * 86400000).toISOString()
    const d30 = new Date(Date.now() - 30 * 86400000).toISOString()

    const { data: expenses, error } = await allRows(supabaseAdmin
      .from('business_expenses')
      .select('id,label,amount,category,expense_date')
      .eq('business_id', business_id)
      .gte('expense_date', d90).order('id'))
    if (error) return { decisions, totalAnomalyValue }

    const recent = (expenses ?? []).filter(e => String(e.expense_date) >= d30)
    const historical = (expenses ?? []).filter(e => String(e.expense_date) < d30)

    // Build per-category historical value arrays for IQR computation
    const catValues: Record<string, number[]> = {}
    for (const exp of historical) {
      const cat = String(exp.category ?? 'other')
      if (!catValues[cat]) catValues[cat] = []
      catValues[cat].push(Number(exp.amount))
    }

    for (const exp of recent) {
      const cat = String(exp.category ?? 'other')
      const vals = catValues[cat]
      if (!vals || vals.length === 0) continue
      const amount = Number(exp.amount)
      const fence = iqrFence(vals)
      const zScore = fence.stdDev > 0 ? (amount - fence.mean) / fence.stdDev : 0
      // Flag if above IQR upper fence OR z-score > 2.5
      const isAnomaly = amount > fence.hi || zScore > 2.5
      if (!isAnomaly) continue
      const deviationPct = fence.mean > 0 ? ((amount - fence.mean) / fence.mean) * 100 : 0

      const { count } = await supabaseAdmin
        .from('expense_anomalies')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', business_id)
        .eq('expense_description', String(exp.label) + ' $' + amount.toFixed(0))
      if ((count ?? 0) > 0) continue

      totalAnomalyValue += amount - fence.mean

      const causes = await this.claudeStructured<string[]>({
        system: 'Return a JSON array of 3 short possible causes for this expense anomaly.',
        user: String(exp.label) + ' in category ' + cat + ' costs $' + amount.toFixed(0) + ' vs avg $' + fence.mean.toFixed(0) + ' (IQR fence $' + fence.hi.toFixed(0) + ', z=' + zScore.toFixed(1) + '). What are 3 possible causes?',
        maxTokens: 150,
        agent_key: 'reconciliation',
        role: 'analysis',
        business_id,
      })

      await supabaseAdmin.from('expense_anomalies').insert({
        business_id,
        source: 'manual',
        expense_category: cat,
        expense_description: String(exp.label) + ' $' + amount.toFixed(0),
        amount,
        expected_range_low: Math.max(0, fence.lo),
        expected_range_high: fence.hi,
        deviation_pct: Math.round(deviationPct),
        possible_causes: causes ?? ['Seasonal variation', 'Price increase from supplier', 'One-off expense'],
        status: 'open',
      })

      if (deviationPct > 100 || zScore > 2.5) {
        decisions.push({
          agent_type: 'reconciliation',
          business_id,
          decision_data: { category: cat, amount, mean: fence.mean, iqr_hi: fence.hi, z_score: Math.round(zScore * 10) / 10, deviation_pct: Math.round(deviationPct) },
          reasoning: String(exp.label) + ' is ' + Math.round(deviationPct) + '% above category average ($' + amount.toFixed(0) + ' vs $' + fence.mean.toFixed(0) + ' mean, z=' + zScore.toFixed(1) + '). IQR upper fence: $' + fence.hi.toFixed(0) + '.',
          confidence_score: 0.85,
          projected_impact_cents: Math.round(Math.max(0, amount - fence.mean) * 100),
          expires_at: new Date(Date.now() + 14 * 86400000).toISOString(),
          status: 'pending',
        })
      }
    }

    return { decisions, totalAnomalyValue }
  }

  /** Wages for these timesheets in dollars, or null with the reason when any of them cannot be priced. */
  private async wagesFor(business_id: string, sheets: PaidSheet[] | null, readErr: { message: string } | null): Promise<{ dollars: number | null; why: string }> {
    if (readErr) {
      console.error('[reconciliation] timesheets read failed:', readErr.message)
      return { dollars: null, why: 'Timesheets could not be read.' }
    }
    if (!sheets?.length) return { dollars: 0, why: '' }
    const paid = await payForSheets(business_id, sheets, await resolveBusinessTimezone(business_id))
    if (paid.unknown) return { dollars: null, why: `${paid.unknown} shift${paid.unknown === 1 ? ' has' : 's have'} no pay rate on file (${paid.unknown_hours} hours).` }
    return { dollars: Math.round(paid.total) / 100, why: '' }
  }

  // WIRE-4 — next-week cash-flow forecast, grounded in real 4-week trends. Idempotent per
  // (business_id, forecast_week). All amounts DOLLARS.
  async generateCashFlowForecast(business_id: string): Promise<void> {
    const now = Date.now()
    const since28 = new Date(now - 28 * 86400000).toISOString()
    const since7 = new Date(now - 7 * 86400000).toISOString()

    // Weekly POS revenue = (last 28d completed revenue) / 4.
    const { data: sales } = await orStop(allRows(supabaseAdmin.from('pos_sales')
      .select('total_amount').eq('business_id', business_id).eq('status', 'completed').gte('created_at', since28).order('id')))
    const rev28 = (sales ?? []).reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
    const predicted_pos_revenue = Math.round((rev28 / 4) * 100) / 100

    // Weekly payroll from last 7d timesheets (total_pay_cents ?? rate×hours), CENTS → DOLLARS.
    const { data: ts, error: tsErr } = await allRows(supabaseAdmin.from('pos_timesheets')
      .select('staff_member_id,staff_id,clock_in,hours_worked,total_pay_cents,pay_rate_cents').eq('business_id', business_id).gte('clock_in', since7).order('id'))
    // null = not known. A shift with no pay rate used to count as $0 of wages, which made the week look better than it is.
    const wages = await this.wagesFor(business_id, ts, tsErr)
    const predicted_payroll = wages.dollars

    // Weekly expense buckets from last 28d business_expenses (by expense_date), /4.
    const { data: exps } = await orStop(allRows(supabaseAdmin.from('business_expenses')
      .select('amount,category').eq('business_id', business_id).gte('expense_date', since28.slice(0, 10)).order('id')))
    let supplier = 0, rentUtil = 0, otherFixed = 0
    for (const e of exps ?? []) {
      const cat = String(e.category ?? '').toLowerCase(); const amt = Number(e.amount ?? 0)
      if (cat.includes('supplier') || cat.includes('stock') || cat.includes('cogs') || cat.includes('inventory')) supplier += amt
      else if (cat.includes('rent') || cat.includes('utilit') || cat.includes('electric') || cat.includes('water') || cat.includes('gas')) rentUtil += amt
      else otherFixed += amt
    }
    const predicted_supplier_payments = Math.round(supplier / 4 * 100) / 100
    const predicted_rent_utilities = Math.round(rentUtil / 4 * 100) / 100
    const predicted_other_fixed = Math.round(otherFixed / 4 * 100) / 100
    // GST set-aside: ~1/11 of GST-inclusive revenue, spread weekly.
    const predicted_bas_gst = Math.round((predicted_pos_revenue / 11) * 100) / 100

    const outflow = (predicted_payroll ?? 0) + predicted_supplier_payments + predicted_rent_utilities + predicted_other_fixed + predicted_bas_gst
    const net = predicted_pos_revenue - outflow
    // Opening cash proxy = max(0, trailing 4-week net) — documented estimate (no bank feed).
    const openingEstimate = Math.max(0, Math.round((rev28 - ((predicted_payroll ?? 0) + predicted_supplier_payments + predicted_rent_utilities + predicted_other_fixed) * 4) * 100) / 100)
    const closingEstimate = Math.round((openingEstimate + net) * 100) / 100
    const opening_cash_position = predicted_payroll == null ? null : openingEstimate
    const closing_cash_position = predicted_payroll == null ? null : closingEstimate

    let risk_level: 'low' | 'medium' | 'high' = 'low'
    // FIX-HONESTY-1 — with no sales, wages or costs at all, "inflows cover outflows" is 0 ≥ 0, not a
    // finding. risk_level's CHECK has no 'unknown', so the level stays 'low' and the REASON says the
    // truth; the Finance page recognises the all-zero row and shows "not enough data" instead.
    const noInputs = rev28 === 0 && predicted_payroll === 0 && supplier === 0 && rentUtil === 0 && otherFixed === 0
    let risk_reason = noInputs
      ? 'Not enough data: no completed sales, timesheets or expenses in the last 4 weeks.'
      : 'Projected inflows cover the week\'s outflows.'
    const actions: Array<{ label: string }> = []
    if (closingEstimate < 0) { // true with or without the missing wages, which only make it lower
      risk_level = 'high'; risk_reason = `Projected closing cash $${closingEstimate.toFixed(0)} is negative — outflows ($${outflow.toFixed(0)}) exceed inflows ($${predicted_pos_revenue.toFixed(0)}).`
      actions.push({ label: 'Delay non-urgent supplier payments' }, { label: 'Review the week\'s roster vs forecast revenue' })
    } else if (net < 0) {
      risk_level = 'medium'; risk_reason = `This week runs a deficit of $${Math.abs(net).toFixed(0)}; the opening buffer absorbs it.`
      actions.push({ label: 'Watch discretionary spend this week' })
    }

    if (predicted_payroll == null) {
      // The column has no 'unknown', so the level is not left at a reassuring 'low'.
      if (risk_level === 'low') { risk_level = 'medium'; risk_reason = '' }
      risk_reason = `${wages.why} Cash for the week is not known. ${risk_reason}`.trim()
      actions.push({ label: 'Add the missing pay rates in Staff' })
    }

    // forecast_week = start of next week (Mon).
    const d = new Date(now + 7 * 86400000); d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
    const forecast_week = d.toISOString().slice(0, 10)
    const week_number = Math.ceil((d.getTime() - new Date(d.getFullYear(), 0, 1).getTime()) / (7 * 86400000))

    const { error: cashErr } = await supabaseAdmin.from('cash_flow_forecasts').upsert({
      business_id, week_number, forecast_week,
      predicted_pos_revenue, predicted_supplier_payments, predicted_payroll,
      predicted_rent_utilities, predicted_other_fixed, predicted_bas_gst,
      opening_cash_position, closing_cash_position,
      reorder_events: [], reorder_total_cost: 0,
      risk_level, risk_reason, actions,
    }, { onConflict: 'business_id,forecast_week,week_number' })
    if (cashErr) throw new Error('cash-flow forecast was not saved: ' + cashErr.message)
  }

  async generateMonthlyPL(business_id: string, month: number, year: number): Promise<void> {
    // INTEL-COMPUTE-2 — was `new Date(year, month-1, 1)`, server-local (UTC on Vercel) construction,
    // not AEST. toAESTStart() on explicit YYYY-MM-01 strings gives the real local month boundary.
    const nextMonth = month === 12 ? 1 : month + 1
    const nextMonthYear = month === 12 ? year + 1 : year
    const monthStart = new Date(toAESTStart(`${year}-${String(month).padStart(2, '0')}-01`))
    const monthEnd = new Date(toAESTStart(`${nextMonthYear}-${String(nextMonth).padStart(2, '0')}-01`))

    // Revenue
    const { data: sales } = await orStop(allRows(supabaseAdmin
      .from('pos_sales')
      .select('total_amount,status')
      .eq('business_id', business_id)
      .gte('created_at', monthStart.toISOString())
      .lt('created_at', monthEnd.toISOString()).order('id')))

    const allSales = sales ?? []
    // INTEL-COMPUTE-2 — was `!== 'voided' && !== 'refunded'`, which still admitted 'draft' rows.
    // 'completed' is the only status that represents real, finished sales.
    const gross_revenue = allSales.filter(s => s.status === 'completed').reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
    const refunds_total = allSales.filter(s => s.status === 'refunded').reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
    const net_revenue = gross_revenue - refunds_total

    // COGS from supplier invoices
    let cogs_from_supplier_invoices = 0
    const { data: invoices, error: cogsErr } = await allRows(supabaseAdmin
      .from('supplier_invoices')
      .select('total')
      .eq('business_id', business_id)
      .gte('invoice_date', monthStart.toISOString().slice(0, 10))
      .lt('invoice_date', monthEnd.toISOString().slice(0, 10)).order('id'))
    if (cogsErr) console.error('[reconciliation] supplier invoice costs read failed (counted as 0):', cogsErr.message)
    cogs_from_supplier_invoices = (invoices ?? []).reduce((s, r) => s + Number(r.total ?? 0), 0)

    const gross_profit = net_revenue - cogs_from_supplier_invoices
    const gross_margin_pct = net_revenue > 0 ? (gross_profit / net_revenue) * 100 : 0

    // Labour cost from timesheets (pay_rate_cents is CENTS per RULE 6)
    const { data: timesheets, error: timesheetErr } = await allRows(supabaseAdmin
      .from('pos_timesheets')
      .select('staff_member_id,staff_id,clock_in,hours_worked,total_pay_cents,pay_rate_cents')
      .eq('business_id', business_id)
      .gte('clock_in', monthStart.toISOString())
      .lt('clock_in', monthEnd.toISOString()).order('id'))

    // null = not known: at least one shift has no pay rate on file. It used to count as $0, which overstated the profit.
    const wages = await this.wagesFor(business_id, timesheets, timesheetErr)
    const labour_cost = wages.dollars

    // Other expenses from business_expenses
    const { data: expRows } = await orStop(allRows(supabaseAdmin
      .from('business_expenses')
      .select('amount,category')
      .eq('business_id', business_id)
      .gte('expense_date', monthStart.toISOString().slice(0, 10))
      .lt('expense_date', monthEnd.toISOString().slice(0, 10)).order('id')))
      .then(r => r, () => ({ data: null }))

    let rent_utilities = 0, marketing_cost = 0, other_expenses = 0
    for (const exp of expRows ?? []) {
      const cat = String(exp.category ?? '').toLowerCase()
      const amt = Number(exp.amount ?? 0)
      if (cat === 'rent' || cat === 'utilities' || cat === 'electricity' || cat === 'water') rent_utilities += amt
      else if (cat === 'marketing' || cat === 'advertising') marketing_cost += amt
      else other_expenses += amt
    }

    const total_expenses = labour_cost == null ? null : labour_cost + rent_utilities + marketing_cost + other_expenses
    const ebitda = total_expenses == null ? null : gross_profit - total_expenses

    // vs last month
    const lastMonthStart = new Date(year, month - 2, 1)
    const { data: lastMonthRow } = await supabaseAdmin
      .from('monthly_pl_reports')
      .select('net_revenue,gross_margin_pct')
      .eq('business_id', business_id)
      .eq('period_year', month === 1 ? year - 1 : year)
      .eq('period_month', month === 1 ? 12 : month - 1)
      .maybeSingle()
    void lastMonthStart // suppress unused warning

    const revenue_vs_last_month_pct = lastMonthRow?.net_revenue && Number(lastMonthRow.net_revenue) > 0
      ? ((net_revenue - Number(lastMonthRow.net_revenue)) / Number(lastMonthRow.net_revenue)) * 100 : 0
    const margin_vs_last_month_pct = lastMonthRow?.gross_margin_pct
      ? gross_margin_pct - Number(lastMonthRow.gross_margin_pct) : 0

    const narrative = await this.claudeReason({
      system: 'You write concise financial summaries for small business owners. 3 sentences max.',
      user: 'Month ' + String(month) + '/' + String(year) + ' P&L: Revenue $' + net_revenue.toFixed(0) + ', COGS $' + cogs_from_supplier_invoices.toFixed(0) + ', Gross margin ' + gross_margin_pct.toFixed(1) + '%, ' + (labour_cost == null || ebitda == null ? 'Labour and EBITDA are NOT KNOWN (' + wages.why + ' Say that plainly and give no figure for either.)' : 'Labour $' + labour_cost.toFixed(0) + ', EBITDA $' + ebitda.toFixed(0)) + '. Revenue vs last month: ' + revenue_vs_last_month_pct.toFixed(1) + '%. Write a 3-sentence monthly summary with headline, key driver, and one recommendation.',
      maxTokens: 200,
      agent_key: 'reconciliation',
      role: 'narrative',
      business_id,
    })

    const { error: plErr } = await supabaseAdmin.from('monthly_pl_reports').upsert({
      business_id,
      period_month: month,
      period_year: year,
      gross_revenue: Math.round(gross_revenue * 100) / 100,
      refunds_total: Math.round(refunds_total * 100) / 100,
      net_revenue: Math.round(net_revenue * 100) / 100,
      cogs_from_supplier_invoices: Math.round(cogs_from_supplier_invoices * 100) / 100,
      gross_profit: Math.round(gross_profit * 100) / 100,
      gross_margin_pct: Math.round(gross_margin_pct * 10) / 10,
      labour_cost: labour_cost == null ? null : Math.round(labour_cost * 100) / 100,
      rent_utilities: Math.round(rent_utilities * 100) / 100,
      marketing_cost: Math.round(marketing_cost * 100) / 100,
      other_expenses: Math.round(other_expenses * 100) / 100,
      total_expenses: total_expenses == null ? null : Math.round(total_expenses * 100) / 100,
      ebitda: ebitda == null ? null : Math.round(ebitda * 100) / 100,
      revenue_vs_last_month_pct: Math.round(revenue_vs_last_month_pct * 10) / 10,
      margin_vs_last_month_pct: Math.round(margin_vs_last_month_pct * 10) / 10,
      summary_narrative: narrative || null,
      generated_at: new Date().toISOString(),
    }, { onConflict: 'business_id,period_year,period_month' })
    if (plErr) throw new Error('monthly P&L was not saved: ' + plErr.message)
  }

  private async quarterEndCheck(business_id: string, config: Record<string, unknown>): Promise<void> {
    const today = new Date()
    const m = today.getMonth() + 1 // 1-12
    const d = today.getDate()
    const isQuarterEnd = (m === 9 && d === 30) || (m === 12 && d === 31) || (m === 3 && d === 31) || (m === 6 && d === 30)
    if (!isQuarterEnd) return

    const accountantEmail = String(config.accountant_email ?? '')
    if (!accountantEmail || !process.env.RESEND_API_KEY) return

    // Get quarter summary
    const qStart = m === 9 ? new Date(today.getFullYear(), 6, 1) :
      m === 12 ? new Date(today.getFullYear(), 9, 1) :
      m === 3 ? new Date(today.getFullYear(), 0, 1) :
      new Date(today.getFullYear(), 3, 1)

    const { data: plRows } = await supabaseAdmin
      .from('monthly_pl_reports')
      .select('period_month,period_year,net_revenue,gross_margin_pct,ebitda,summary_narrative')
      .eq('business_id', business_id)
      .gte('generated_at', qStart.toISOString())
      .order('period_year').order('period_month')

    const { data: reconRows } = await supabaseAdmin
      .from('daily_reconciliations')
      .select('recon_date,status,variance_amount')
      .eq('business_id', business_id)
      .gte('recon_date', qStart.toISOString().slice(0, 10))

    const { data: biz } = await supabaseAdmin.from('businesses').select('name').eq('id', business_id).maybeSingle()

    const totalRevenue = (plRows ?? []).reduce((s, r) => s + Number(r.net_revenue ?? 0), 0)
    const variances = (reconRows ?? []).filter(r => r.status === 'flagged' || r.status === 'variance').length // SCAM-FIX-1 P3: 'flagged' is the CHECK-valid spelling

    const handoverLetter = await this.claudeReason({
      system: 'Write a professional accountant handover letter for an Australian business. Formal tone.',
      user: 'Business: ' + String(biz?.name ?? '') + '. Quarter ending ' + today.toISOString().slice(0, 10) + '. Total revenue: $' + totalRevenue.toFixed(0) + '. Months: ' + (plRows ?? []).map(r => 'Month ' + String(r.period_month) + ' revenue $' + Number(r.net_revenue).toFixed(0) + ', margin ' + Number(r.gross_margin_pct).toFixed(1) + '%').join('; ') + '. Reconciliation: ' + String(variances) + ' variances detected. Write a 4-sentence handover letter summarising the quarter for the accountant.',
      maxTokens: 300,
      agent_key: 'reconciliation',
      role: 'narrative',
      business_id,
    })

    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'Aria <noreply@ariaos.site>',
        to: accountantEmail,
        subject: 'Quarter-end handover package — ' + String(biz?.name ?? '') + ' Q' + String(m <= 3 ? 3 : m <= 6 ? 4 : m <= 9 ? 1 : 2),
        html: '<div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px">' +
          '<h2>Quarter-end Financial Handover</h2><p>' + (handoverLetter ?? '') + '</p>' +
          '<h3>Monthly Revenue Summary</h3>' +
          (plRows ?? []).map(r => '<p><strong>' + String(r.period_month) + '/' + String(r.period_year) + '</strong>: $' + Number(r.net_revenue).toFixed(0) + ' revenue, ' + Number(r.gross_margin_pct).toFixed(1) + '% margin, ' + (r.ebitda == null ? 'EBITDA not known (some shifts have no pay rate)' : '$' + Number(r.ebitda).toFixed(0) + ' EBITDA') + '</p>').join('') +
          '<p><strong>Reconciliation Variances:</strong> ' + String(variances) + ' flagged across ' + String((reconRows ?? []).length) + ' days</p>' +
          '<p style="font-size:12px;color:#999">Generated by Aria OS · ' + today.toISOString().slice(0, 10) + '</p></div>',
      }),
    }).catch(() => {})
  }
}
