/**
 * M280 — "If you ever sold the shop": the records a buyer asks for, which ones are here, and which are missing. No value is put on the shop and
 * nothing here is advice. The list follows the Queensland Government's page for sellers (business.qld.gov.au, documents for buyers, read 2 January 2027).
 */
export type State = 'here' | 'part' | 'missing' | 'not_kept' | 'unread'
export interface SaleRecord { id: string; name: string; why: string; state: State; says: string; href?: string; open?: string }
export const LIST_FROM = { name: 'Queensland Government: documents for buyers', url: 'https://www.business.qld.gov.au/running-business/leaving-business/selling/documents-buyers' }

/** What was found. null = it could not be read, and then it is never called missing. */
export interface Found {
  months: number | null; spending_months: number | null; bas: number | null; pay_runs: number | null; staff: number | null; staff_papers: number | null
  stock: { total: number; counted: number; recent: number } | null; suppliers: number | null; supplier_contracts: number | null; bills: number | null
  papers: Array<{ title: string; category: string | null; has_file: boolean; expiry: string | null }> | null; customers: number | null; reviews: number | null
}
const n = (x: number, one: string, more = one + 's') => `${x} ${x === 1 ? one : more}`
const r = (id: string, name: string, why: string, v: unknown, f: () => Pick<SaleRecord, 'state' | 'says'>, link?: [string, string]): SaleRecord => ({ id, name, why, ...(v === null ? { state: 'unread' as const, says: 'Aria could not look just now.' } : f()), ...(link ? { href: link[0], open: link[1] } : {}) })
const kept = (id: string, name: string, why: string, says: string): SaleRecord => ({ id, name, why, state: 'not_kept', says })

export function saleRecords(f: Found, today: string): SaleRecord[] {
  const paper = (id: string, name: string, why: string, words: RegExp, without: string): SaleRecord => r(id, name, why, f.papers, () => {
    const hit = (f.papers ?? []).filter(p => words.test(`${p.title} ${p.category ?? ''}`)), filed = hit.filter(p => p.has_file), old = filed.filter(p => p.expiry && p.expiry < today)
    return !hit.length ? { state: 'missing', says: without } : filed.length === hit.length && !old.length ? { state: 'here', says: `${hit.map(p => p.title).slice(0, 4).join(', ')}.` }
      : { state: 'part', says: filed.length < hit.length ? `${n(hit.length - filed.length, 'item')} listed with no paper kept: ${hit.filter(p => !p.has_file).map(p => p.title).slice(0, 3).join(', ')}.` : `Out of date: ${old.map(p => p.title).slice(0, 3).join(', ')}.` }
  }, ['/dashboard/compliance', 'Licences and papers'])
  return [
    r('sales', 'Sales, month by month', 'Buyers usually want two to three years.', f.months, () => (f.months! >= 24 ? { state: 'here', says: `${n(f.months!, 'month')} with sales on record.` } : f.months! > 0 ? { state: 'part', says: `${n(f.months!, 'month')} with sales on record here. Older figures are wherever you kept them before.` } : { state: 'missing', says: 'No sales are on record here yet.' }), ['/print/trading-record', 'Trading record']),
    r('costs', 'What the shop costs to run', 'Rent, power, bills and other spending, to work out the profit.', f.spending_months === null || f.bills === null ? null : 1, () => (f.spending_months! >= 12 ? { state: 'here', says: `Spending or supplier bills in ${n(f.spending_months!, 'month')}.` } : f.spending_months! > 0 ? { state: 'part', says: `Spending or supplier bills in only ${n(f.spending_months!, 'month')}. Profit cannot be shown for the others.` } : { state: 'missing', says: 'No spending or supplier bills are on record.' }), ['/dashboard/finance', 'Finance']),
    r('bas', 'BAS statements', 'To check your sales and GST against what was lodged.', f.bas, () => (f.bas! > 0 ? { state: 'part', says: `${n(f.bas!, 'quarter')} worked out here. The lodged copies are with the ATO or your accountant.` } : { state: 'missing', says: 'None worked out here. The lodged copies are with the ATO or your accountant.' }), ['/dashboard/bas', 'BAS']),
    kept('tax', 'Tax returns and balance sheets', 'Usually two to three years.', 'Aria does not keep these. Ask your accountant.'),
    r('wages', 'Wages and super', 'What the team costs, and that super was paid.', f.pay_runs, () => (f.pay_runs! > 0 ? { state: 'here', says: `${n(f.pay_runs!, 'pay run')} on record.` } : { state: 'missing', says: 'No pay runs are on record here.' }), ['/dashboard/staff/payroll', 'Pay']),
    r('staff', 'Staff agreements', 'Who works there, on what terms.', f.staff === null || f.staff_papers === null ? null : 1, () => (f.staff === 0 ? { state: 'not_kept', says: 'No staff are on record.' } : f.staff_papers! > 0 ? { state: 'part', says: `${n(f.staff!, 'person', 'people')} on record, ${n(f.staff_papers!, 'signed agreement')} kept.` } : { state: 'missing', says: `${n(f.staff!, 'person', 'people')} on record, no signed agreements kept.` }), ['/dashboard/staff', 'Team']),
    r('stock', 'Stock on hand', 'Stock is usually counted again on the day.', f.stock, () => (f.stock!.total === 0 ? { state: 'missing', says: 'No stock is on record.' } : f.stock!.recent === f.stock!.total ? { state: 'here', says: `All ${n(f.stock!.total, 'product')} counted in the last 90 days.` } : { state: f.stock!.counted ? 'part' : 'missing', says: `${f.stock!.recent} of ${n(f.stock!.total, 'product')} counted in the last 90 days, ${f.stock!.total - f.stock!.counted} never counted.` }), ['/dashboard/stocktake', 'Stocktake']),
    r('suppliers', 'Suppliers and their terms', 'Who supplies you and what was agreed.', f.suppliers === null || f.supplier_contracts === null ? null : 1, () => (f.suppliers === 0 ? { state: 'missing', says: 'No suppliers are on record.' } : f.supplier_contracts! > 0 ? { state: 'here', says: `${n(f.suppliers!, 'supplier')}, ${n(f.supplier_contracts!, 'agreement')} kept.` } : { state: 'part', says: `${n(f.suppliers!, 'supplier')} on record. No agreements are kept.` }), ['/dashboard/suppliers', 'Suppliers']),
    paper('lease', 'The lease', 'How long it runs and what it costs. The landlord usually has to agree.', /\b(lease|tenancy|rental agreement)\b/i, 'Not kept here. Add it to your licences and papers to have it in one place.'),
    paper('licences', 'Licences and permits', 'Which ones pass to a new owner and which do not.', /licen[cs]e|permit|registration|food safety|council|liquor/i, 'None are on record.'),
    paper('insurance', 'Insurance', 'What is covered now.', /insurance|cover\b/i, 'Not kept here.'),
    kept('equipment', 'List of equipment', 'What is included, its age, and what is rented.', 'Aria does not keep one. Write it down with receipts for the big items.'),
    kept('loans', 'Loans and finance on equipment', 'What is owed, and on what.', 'Aria does not keep these. Ask your bank or broker.'),
    r('customers', 'Customers', 'How many, and how often they come. Names and numbers are personal: keep them out of what you show.', f.customers, () => (f.customers! > 0 ? { state: 'here', says: `${n(f.customers!, 'customer')} on record.` } : { state: 'missing', says: 'No customers are on record.' }), ['/dashboard/customers', 'Customers']),
    r('reviews', 'Reviews', 'What people say about the shop.', f.reviews, () => (f.reviews! > 0 ? { state: 'here', says: `${n(f.reviews!, 'review')} on record.` } : { state: 'missing', says: 'No reviews are on record.' }), ['/dashboard/reviews', 'Reviews']),
  ]
}
