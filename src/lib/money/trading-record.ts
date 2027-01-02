/**
 * M93h / V10 — the trading record: what the shop sold, month by month, for a landlord, supplier or buyer. PURE. It is part of the lender pack
 * (lender-pack.ts adds it all up, here it is only narrowed), so the two can never show different sales. No bills, wages or bank figures are in it.
 * The code is made from the figures themselves: change one and it no longer matches.
 */
import { createHash } from 'node:crypto'
import type { LenderPack } from './lender-pack'

export interface RecordMonth { label: string; sales: number; refunds: number; gst: number; net: number; transactions: number; days: number }
export interface TradingRecord { business: LenderPack['business']; made_on: string; from: string; to: string; months: RecordMonth[]; totals: Omit<RecordMonth, 'label'>; source: string; gaps: string[] }

export function toRecord(p: LenderPack): TradingRecord {
  const row = (m: Omit<RecordMonth, 'label'>) => ({ sales: m.sales, refunds: m.refunds, gst: m.gst, net: m.net, transactions: m.transactions, days: m.days })
  const none = p.months.filter(m => !m.transactions).map(m => m.label), t = p.totals
  return {
    business: p.business, made_on: p.made_on, from: p.from, to: p.to, months: p.months.map(m => ({ label: m.label, ...row(m) })), totals: row(t), source: p.sources.sales,
    gaps: [
      none.length ? `No sales are recorded in ${none.join(', ')}. The shop may have been shut, or not using Aria yet.` : '',
      'Trading days are days with at least one completed sale. A day with none is not counted, whatever the reason.',
      t.gst_unknown ? `${t.gst_unknown} ${t.gst_unknown === 1 ? 'sale has' : 'sales have'} no GST recorded, so GST is at least the figure shown.` : '',
      'Sales made outside Aria are not here.', p.business.abn ? '' : 'No ABN is on file.',
    ].filter(Boolean),
  }
}
/** The same figures always give the same text, whatever order they were stored in. */
const plain = (v: unknown): unknown => (Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, plain(x)])) : v)
export const checkCode = (r: TradingRecord): string => createHash('sha256').update(JSON.stringify(plain(r))).digest('hex').slice(0, 16).toUpperCase().replace(/(.{4})(?=.)/g, '$1-')
