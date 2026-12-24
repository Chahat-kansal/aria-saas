// FIX-HONESTY-1 — what the Finance page may honestly claim, decided in one place.
//
// Live bug (phone audit, 20 Dec 2026): every figure was $0, yet the forecast pill read
// "LOW RISK — Projected inflows cover the week's outflows." Zero in, zero out is not "covered";
// it is no data. `cash_flow_forecasts.risk_level` can only hold low/medium/high, so the stored row
// cannot say "unknown" — the page has to recognise an all-zero forecast and say so itself.

export interface ForecastInputs {
  predicted_pos_revenue: number
  /** null = some shifts have no pay rate, so the figure is not known. That is still data. */
  predicted_payroll: number | null
  predicted_supplier_payments: number
  predicted_rent_utilities: number
  predicted_other_fixed?: number | null
}

/** True only when at least one real input (sales, wages or a cost) fed the forecast. */
export function forecastHasData(f: ForecastInputs): boolean {
  return [f.predicted_pos_revenue, f.predicted_payroll, f.predicted_supplier_payments, f.predicted_rent_utilities, f.predicted_other_fixed ?? 0]
    .some(v => Math.abs(Number(v) || 0) > 0)
}

/** "No anomalies" is only a finding when there were expenses to check. */
export function anomaliesEmptyMessage(expensesInPeriod: number): string {
  return expensesInPeriod > 0
    ? 'No anomalies — expenses are within their expected ranges. ✓'
    : 'No expenses recorded yet, so there is nothing to check. Add your costs on the Cash flow page (⚙ Expenses) and Aria will flag anything unusual.'
}
