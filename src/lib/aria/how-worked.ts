export interface Work { secs: number; tools: Array<{ name: string; ms: number }>; council: boolean; figures: number }
const SAID: Record<string, string> = {
  query_sales: 'Read your sales', compare_periods: 'Compared two periods of sales', get_hourly_sales: 'Read your sales by the hour', get_product_sales_detail: 'Read one product’s sales', get_top: 'Ranked your records', get_summary: 'Read your summary figures', get_money_made: 'Worked out what you made',
  query_inventory: 'Read your stock', query_customers: 'Read your customers', query_bookings: 'Read your bookings', query_calendar: 'Read your hours, bookings and leave', query_business_data: 'Looked up your records', get_business_profile: 'Read your business details',
  get_reviews: 'Read your reviews', get_profit_leaks: 'Checked for profit leaks', compare_with_similar: 'Compared you with shops like yours', get_cashier_performance: 'Read sales by staff member', query_bank_balance: 'Read your bank balance', query_online_orders: 'Read your online orders',
  run_calculation: 'Did the maths in code', web_search: 'Searched the web', fetch_url: 'Read a web page', generate_report: 'Built the file', build_spreadsheet: 'Built the spreadsheet', connector_search: 'Looked at your connected apps', connector_call: 'Read a connected app',
  send_email_now: 'Drafted an email', send_sms_now: 'Drafted a text', counterfactual_simulate: 'Worked through a what-if',
}
const t = (ms: number) => (ms < 950 ? 'under a second' : Math.round(ms / 1000) + ' s')
/** Only what happened: tools that ran, in order, repeats counted; then the time. Pure. */
export function workedLines(w: Work): string[] {
  const out: Array<{ said: string; ms: number; n: number }> = []
  for (const x of w.tools) {
    const said = SAID[x.name] ?? 'Used one of my tools'
    const have = out.find(o => o.said === said)
    if (have) { have.ms += x.ms; have.n++ } else out.push({ said, ms: x.ms, n: 1 })
  }
  const lines = out.map(o => o.said + (o.n > 1 ? ' (' + o.n + ' times)' : '') + ', ' + t(o.ms))
  if (w.council) lines.push('Several advisors looked at it from different sides')
  if (lines.length === 0) lines.push('Answered from the business summary I already had. No further look-ups')
  if (w.figures > 0) lines.push(w.figures + (w.figures === 1 ? ' figure' : ' figures') + ' to check against. Tap a number in the answer to see where it came from')
  return [...lines, 'Took ' + t(w.secs * 1000) + ' in all']
}
