import { allRows, orStop } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { payForSheets, type PaidSheet } from '@/lib/staff/rates-on-file'
import { PAYDAY_SUPER } from '@/lib/staff/pay-extras'
import { superRateFor } from '@/lib/staff/pay-tax'
import { supabaseAdmin } from '@/lib/supabase-admin'
import type { AgentType, AgentRunResult, AgentDecisionInput } from './types'
import { BaseAgent } from './base-agent'
import { toAESTStart, toAESTEnd, businessToday, addDaysYmd } from '@/lib/date-au'
import { basQuarterFacts, netGstLabel } from '@/lib/aria/bas-quarter-facts'

// ATO quarter definitions
export interface BasQuarter {
  quarter: string
  period_start: Date
  period_end: Date
  due_date: Date
}

// FIX-HONESTY-1 — `const FY = 2026` was hard-coded here. From 1 Jul 2026 no quarter matched "now",
// so the `?? quarters[3]` fallback answered Q4 FY2026 (Apr–Jun 2026) for every day after it: the
// owner opened "Current Quarter" in December and saw April–June. The financial year is now derived
// from the venue's LOCAL calendar date (date-au, DST-aware), never a constant and never UTC — at
// 8am on 1 Oct in Melbourne it is still 30 Sep in UTC.

/** Pure: the ATO quarter that contains the local calendar date `ymd` (YYYY-MM-DD). */
export function quarterForYmd(ymd: string): BasQuarter {
  const year = Number(ymd.slice(0, 4))
  const month = Number(ymd.slice(5, 7)) // 1–12
  // AU financial year N runs 1 Jul (N-1) → 30 Jun N.
  const fy = month >= 7 ? year + 1 : year
  const quarters: BasQuarter[] = [
    { quarter: 'Q1 FY' + fy, period_start: new Date(fy - 1 + '-07-01'), period_end: new Date(fy - 1 + '-09-30'), due_date: new Date(fy - 1 + '-10-28') },
    { quarter: 'Q2 FY' + fy, period_start: new Date(fy - 1 + '-10-01'), period_end: new Date(fy - 1 + '-12-31'), due_date: new Date(fy + '-02-28') },
    { quarter: 'Q3 FY' + fy, period_start: new Date(fy + '-01-01'), period_end: new Date(fy + '-03-31'), due_date: new Date(fy + '-04-28') },
    { quarter: 'Q4 FY' + fy, period_start: new Date(fy + '-04-01'), period_end: new Date(fy + '-06-30'), due_date: new Date(fy + '-07-28') },
  ]
  if (month >= 7 && month <= 9) return quarters[0]
  if (month >= 10) return quarters[1]
  if (month <= 3) return quarters[2]
  return quarters[3]
}

/** FIX-SWEEP-A P7 — the quarter before `q`: the quarter containing the day before it starts. */
export function priorQuarter(q: BasQuarter): BasQuarter {
  const start = q.period_start.toISOString().slice(0, 10)
  return quarterForYmd(addDaysYmd(start, -1))
}

/** The quarter the venue is in right now (local calendar date in `tz`, Melbourne by default). */
export function getCurrentQuarter(at: Date = new Date(), tz?: string | null): BasQuarter {
  return quarterForYmd(businessToday(tz, at))
}

export class BasAgent extends BaseAgent {
  type: AgentType = 'bas_compliance'

  async run(business_id: string): Promise<AgentRunResult> {
    const start = Date.now()
    const errors: Error[] = []
    const q = getCurrentQuarter()
    try {
      const settings = await this.getSettings(business_id)
      if (!settings.enabled) return { decisions: [], errors: [], duration_ms: Date.now() - start }
      const basConfig = settings.config as { gst_rate?: number; payg_withholding_rate?: number; super_guarantee_rate?: number }
      const { totalPayable, dueDate, quarter, superRatePct } = await this.generateBasDraft(business_id, q.period_start, q.period_end, basConfig)
      if (totalPayable > 0) {
        const decision: AgentDecisionInput = {
          business_id,
          agent_type: 'bas_compliance' as AgentType,
          decision_data: {
            action_type: 'review_bas_draft',
            quarter,
            total_payable: Math.round(totalPayable * 100) / 100,
            due_date: dueDate.toISOString().slice(0, 10),
            super_rate_used: superRatePct,
            super_rate_flag: 'ACTION REQUIRED: Confirm the current AU super guarantee rate (' + superRatePct + '%) is correct for this financial year with your accountant before lodging.',
          },
          reasoning: 'BAS ' + quarter + ' draft prepared: $' + totalPayable.toFixed(0) + ' payable by ' + dueDate.toISOString().slice(0, 10) + '. Super at ' + superRatePct + '% — owner must confirm rate before lodging.',
          confidence_score: 0.95,
          projected_impact_cents: Math.round(totalPayable * 100),
          expires_at: dueDate.toISOString(),
        }
        const saved = await this.saveDecisions([decision])
        await this.logRun(business_id, { decisions: saved, errors, duration_ms: Date.now() - start })
        return { decisions: saved, errors, duration_ms: Date.now() - start }
      }
    } catch (e) {
      errors.push(e instanceof Error ? e : new Error(String(e)))
    }
    await this.logRun(business_id, { decisions: [], errors, duration_ms: Date.now() - start })
    return { decisions: [], errors, duration_ms: Date.now() - start }
  }

  async generateBasDraft(business_id: string, period_start: Date, period_end: Date, config: { gst_rate?: number; payg_withholding_rate?: number; super_guarantee_rate?: number } = {}): Promise<{ totalPayable: number; dueDate: Date; quarter: string; superRatePct: number }> {
    const gstRate = Number(config.gst_rate ?? 0.10)
    const paygRate = Number(config.payg_withholding_rate ?? 0.19)
    const superRate = Number(config.super_guarantee_rate ?? superRateFor(null) / 100)
    const superRatePct = Math.round(superRate * 1000) / 10
    // INTEL-COMPUTE-2 — period_start/period_end's CALENDAR DATE (extracted below) is correct; only
    // their time-of-day was wrong (raw .toISOString() treats the quarter boundary as UTC midnight,
    // not AEST midnight). toAESTStart/toAESTEnd reinterpret the same calendar date as the real local
    // quarter boundary, the same canonical rule getRevenueSnapshot() uses.
    const startStr = toAESTStart(period_start.toISOString().slice(0, 10))
    const endStr = toAESTEnd(period_end.toISOString().slice(0, 10))

    // Determine quarter label
    const q = (() => {
      const month = period_start.getMonth()
      const year = period_start.getFullYear()
      if (month === 6) return 'Q1 FY' + (year + 1)
      if (month === 9) return 'Q2 FY' + (year + 1)
      if (month === 0) return 'Q3 FY' + year
      if (month === 3) return 'Q4 FY' + year
      return 'Q? FY' + year
    })()

    const dueDate = (() => {
      const month = period_end.getMonth()
      const year = period_end.getFullYear()
      if (month === 8) return new Date(year + '-10-28') // Sep → Oct 28
      if (month === 11) return new Date((year + 1) + '-02-28') // Dec → Feb 28
      if (month === 2) return new Date(year + '-04-28') // Mar → Apr 28
      if (month === 5) return new Date(year + '-07-28') // Jun → Jul 28
      return new Date(year + '-10-28')
    })()

    // STEP 1: G1 Total sales
    // INTEL-COMPUTE-2 — was neq('voided'), which admits draft (held/parked cart) and refunded rows
    // into the actual BAS G1 figure lodged with the ATO. completed is the only real, finished-sale
    // status.
    const { data: salesData } = await orStop(allRows(supabaseAdmin
      .from('pos_sales')
      .select('total_amount')
      .eq('business_id', business_id)
      .gte('created_at', startStr)
      .lte('created_at', endStr)
      .eq('status', 'completed').order('id')))

    const g1TotalSales = (salesData ?? []).reduce((s, r) => s + Number(r.total_amount ?? 0), 0)

    // STEP 2+3: GST-free and input-taxed sales
    const { data: saleItems } = await orStop(allRows(supabaseAdmin
      .from('pos_sale_items')
      .select('line_total, product_id, pos_sales!inner(created_at, business_id, status)')
      .gte('pos_sales.created_at', startStr)
      .lte('pos_sales.created_at', endStr)
      .eq('pos_sales.status', 'completed') // INTEL-COMPUTE-2 — was neq('voided'), admitted draft/refunded
      .eq('pos_sales.business_id', business_id).order('id')))

    // Get all product classifications for business
    const { data: classifications } = await supabaseAdmin
      .from('product_tax_classifications')
      .select('product_id, gst_treatment')
      .eq('business_id', business_id)

    const classMap: Record<string, string> = {}
    for (const c of classifications ?? []) {
      classMap[c.product_id] = c.gst_treatment
    }

    let g3GstFreeSales = 0
    let g4InputTaxedSales = 0
    let unclassifiedCount = 0

    for (const item of saleItems ?? []) {
      const treatment = classMap[item.product_id]
      if (!treatment) { unclassifiedCount++; continue }
      if (treatment === 'gst_free') g3GstFreeSales += Number(item.line_total ?? 0)
      if (treatment === 'input_taxed') g4InputTaxedSales += Number(item.line_total ?? 0)
    }

    // STEP 4: GST on sales — GST = taxable × rate / (1 + rate)
    const taxableSales = g1TotalSales - g3GstFreeSales - g4InputTaxedSales
    const field1aGstOnSales = taxableSales > 0 ? taxableSales * gstRate / (1 + gstRate) : 0

    // STEP 5: GST credits from purchases
    let field1bGstCredits = 0
    let g11NoncapitalPurchases = 0
    try {
      const { data: invoices } = await orStop(allRows(supabaseAdmin
        .from('supplier_invoices')
        .select('total')
        .eq('business_id', business_id)
        .gte('invoice_date', period_start.toISOString().slice(0, 10))
        .lte('invoice_date', period_end.toISOString().slice(0, 10))
        .neq('status', 'disputed').order('id')))

      g11NoncapitalPurchases = (invoices ?? []).reduce((s, i) => s + Number(i.total ?? 0), 0)
      field1bGstCredits = g11NoncapitalPurchases * gstRate / (1 + gstRate)
    } catch { /* supplier_invoices may not exist */ }

    // STEP 6: Net GST
    const netGst = field1aGstOnSales - field1bGstCredits

    // STEP 7: PAYG Withholding from timesheets
    // LABOUR-TRUTH-1 — this multiplied hours by staff_members.hourly_rate, a column whose DEFAULT is 25, and by 25 again when it was empty. A BAS
    // figure cannot rest on that. Each sheet now costs what was recorded on it, else the person's own rate that day; one nobody can price is left
    // out, and the draft says so.
    const { data: timesheets, error: sheetErr } = await allRows(supabaseAdmin
      .from('pos_timesheets')
      .select('clock_in, hours_worked, staff_member_id, staff_id, staff_name, total_pay_cents, pay_rate_cents, staff_members(first_name, last_name, id)')
      .eq('business_id', business_id)
      .gte('clock_in', startStr)
      .lte('clock_in', endStr).order('id'))

    if (sheetErr) throw new Error('timesheets could not be read: ' + sheetErr.message)
    const sheets = (timesheets ?? []) as unknown as Array<PaidSheet & { staff_name: string | null; staff_members: { id?: string; first_name?: string; last_name?: string } | null }>
    const priced = await payForSheets(business_id, sheets, await resolveBusinessTimezone(business_id))

    let w1TotalSalaryWages = 0
    const noRate = new Map<string, string>()
    const staffEarnings: Record<string, { name: string; staff_member_id: string; earnings: number }> = {}

    for (const [i, ts] of sheets.entries()) {
      const sm = ts.staff_members, cents = priced.cents[i]
      if (cents === null) { noRate.set(sm?.id ?? ts.staff_name ?? '', `${sm?.first_name ?? ''} ${sm?.last_name ?? ''}`.trim() || ts.staff_name || 'someone not on the team list'); continue }
      const earnings = cents / 100
      w1TotalSalaryWages += earnings

      if (sm?.id) {
        const name = (sm.first_name ?? '') + ' ' + (sm.last_name ?? '')
        if (!staffEarnings[sm.id]) staffEarnings[sm.id] = { name, staff_member_id: sm.id, earnings: 0 }
        staffEarnings[sm.id].earnings += earnings
      }
    }

    // Approximate withholding from config (default 19% for sub-$87k annual workers)
    const w2AmountsWithheld = w1TotalSalaryWages * paygRate

    // STEP 8: Super obligations (rate from config, default 12% — owner must confirm for current FY)
    const quarterLabel = q
    // M15 — super stopped being quarterly on 1 July 2026: it is due 7 business days after each pay day. From then on the pay runs say what is owed and by
    // when (staff/super-due.ts). A quarterly row here carried a date months after the real one, so none is written for those quarters.
    const quarterlySuper = period_start.toISOString().slice(0, 10) < PAYDAY_SUPER.from
    const superDueDate = new Date(dueDate.getTime() + 28 * 86400000)

    const superUnsaved: string[] = []
    for (const [staffId, staff] of Object.entries(quarterlySuper ? staffEarnings : {})) {
      if (noRate.has(staffId)) continue   // part of their pay is unknown, so what they are owed is too
      const superOwed = staff.earnings * superRate
      const { error: superErr } = await supabaseAdmin
        .from('super_obligations')
        .upsert({
          business_id,
          staff_member_id: staffId,
          staff_name: staff.name.trim() || 'Unknown',
          quarter: quarterLabel,
          period_start: period_start.toISOString().slice(0, 10),
          period_end: period_end.toISOString().slice(0, 10),
          ordinary_time_earnings: Math.round(staff.earnings * 100) / 100,
          super_rate_pct: superRatePct,
          super_amount_owed: Math.round(superOwed * 100) / 100,
          payment_due_date: superDueDate.toISOString().slice(0, 10),
          // status is left out on purpose: a new row starts as 'pending' (the column default; 'unpaid' is not
          // allowed) and a row the owner has marked paid stays paid when the figures are refreshed.
        }, { onConflict: 'business_id,staff_member_id,period_start' })
      if (superErr) {
        console.error('[bas-agent] super obligation not saved:', superErr.message)
        superUnsaved.push(staff.name.trim() || 'Unknown')
      }
    }

    // STEP 9: Reconciliation gaps
    const gaps: string[] = []
    if (noRate.size > 0) gaps.push('Wages leave out ' + priced.unknown_hours + ' hours: no pay rate on file for ' + [...noRate.values()].join(', ') + '. W1, W2 and super are too low until it is added')
    if (superUnsaved.length > 0) gaps.push('Super was not recorded for ' + superUnsaved.join(', ') + ' — check their super by hand')
    if (unclassifiedCount > 0) gaps.push(unclassifiedCount + ' sale items without GST classification — affects accuracy')
    if (field1bGstCredits === 0 && g11NoncapitalPurchases === 0) gaps.push('No supplier invoices found — GST credits may be understated')

    // STEP 10: Total payable
    const totalPayable = netGst + w2AmountsWithheld

    // STEP 11: Handover summary via Sonnet
    let handoverSummary = ''
    try {
      const { data: bizData } = await supabaseAdmin
        .from('businesses')
        .select('name')
        .eq('id', business_id)
        .maybeSingle()

      // FIX-ROUND-8 P5 (audit 6 W7) — the model was never told today's date, so it called a running quarter
      // "ended" and suggested lodging a nil return mid-quarter. Status / days left / real due date are computed
      // here (venue-local date, same default zone getCurrentQuarter uses) and given as facts (RULE 19).
      const quarterFacts = basQuarterFacts({
        periodStart: period_start.toISOString().slice(0, 10),
        periodEnd: period_end.toISOString().slice(0, 10),
        due: dueDate.toISOString().slice(0, 10),
        today: businessToday(),
      })
      handoverSummary = await this.claudeReason({
        system: 'You are an Australian tax expert writing concise BAS handover notes for accountant review.',
        user: 'Write a concise BAS handover summary (3-4 sentences) for an Australian accountant:\n' +
          'Business: ' + (bizData?.name ?? 'Unknown') + '\n' +
          'Quarter: ' + q + '\n' +
          'Period: ' + period_start.toISOString().slice(0, 10) + ' to ' + period_end.toISOString().slice(0, 10) + '\n' +
          'Due: ' + dueDate.toISOString().slice(0, 10) + '\n' +
          quarterFacts.promptLines.join('\n') + '\n' +
          'G1 Total Sales: $' + g1TotalSales.toFixed(0) + '\n' +
          'G3 GST-free: $' + g3GstFreeSales.toFixed(0) + '\n' +
          '1A GST on sales: $' + field1aGstOnSales.toFixed(0) + '\n' +
          '1B GST credits: $' + field1bGstCredits.toFixed(0) + '\n' +
          'Net GST: $' + netGst.toFixed(0) + netGstLabel(netGst) + '\n' +
          'W1 Wages: $' + w1TotalSalaryWages.toFixed(0) + '\n' +
          'W2 PAYG: $' + w2AmountsWithheld.toFixed(0) + '\n' +
          (noRate.size > 0 ? 'W1 and W2 are incomplete: ' + priced.unknown_hours + ' hours have no pay rate on file and are left out.\n' : '') +
          'Total payable: $' + totalPayable.toFixed(0) + '\n' +
          (unclassifiedCount > 0 ? unclassifiedCount + ' products need GST classification.\n' : '') +
          'Tone: professional, factual, suitable for accountant review.',
        maxTokens: 400,
        model: 'claude-sonnet-4-6',
        agent_key: 'bas_compliance',
        role: 'compliance',
        business_id,
      })
    } catch (e) { console.error('[non-fatal]', e) }

    // STEP 12: Upsert bas_drafts
    // FIX-SWEEP-A P7 (RULE 7) — the write's error used to be discarded, so a rejected save still
    // returned a payable figure (and run() still filed a "draft prepared" decision) for a draft that
    // was never stored. It now throws: run() records it in its errors, the draft route answers 500,
    // and the cron's per-business catch skips that business.
    const { error: draftErr } = await supabaseAdmin
      .from('bas_drafts')
      .upsert({
        business_id,
        quarter: q,
        period_start: period_start.toISOString().slice(0, 10),
        period_end: period_end.toISOString().slice(0, 10),
        due_date: dueDate.toISOString().slice(0, 10),
        g1_total_sales: Math.round(g1TotalSales * 100) / 100,
        g3_gst_free_sales: Math.round(g3GstFreeSales * 100) / 100,
        g4_input_taxed_sales: Math.round(g4InputTaxedSales * 100) / 100,
        field_1a_gst_on_sales: Math.round(field1aGstOnSales * 100) / 100,
        field_1b_gst_credits: Math.round(field1bGstCredits * 100) / 100,
        g11_noncapital_purchases: Math.round(g11NoncapitalPurchases * 100) / 100,
        net_gst: Math.round(netGst * 100) / 100,
        w1_total_salary_wages: Math.round(w1TotalSalaryWages * 100) / 100,
        w2_amounts_withheld: Math.round(w2AmountsWithheld * 100) / 100,
        total_payable: Math.round(totalPayable * 100) / 100,
        unclassified_sales_count: unclassifiedCount,
        reconciliation_gaps: gaps,
        handover_summary: handoverSummary,
        handover_generated_at: handoverSummary ? new Date().toISOString() : null,
      }, { onConflict: 'business_id,period_start' })
    if (draftErr) throw new Error('bas_drafts save failed: ' + draftErr.message)

    return { totalPayable, dueDate, quarter: q, superRatePct }
  }
}
