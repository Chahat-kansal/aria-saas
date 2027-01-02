/** M93h — the record itself, drawn the same way for the owner's print and for the person the link was sent to. */
import { formatAuDate } from '@/lib/date-au'
import { dollars } from '@/lib/money/made'
import type { TradingRecord } from '@/lib/money/trading-record'

const num = { textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } as const, small = { fontSize: 13, color: '#444', margin: '8px 0 0', lineHeight: 1.5 } as const
export const SHEET = '@page{size:A4 portrait;margin:14mm}@media print{.no-print{display:none!important}.tr-w{overflow:visible!important}}.tr-w{overflow-x:auto}.tr-w table{border-collapse:collapse;width:100%;font-size:13px}.tr-w th,.tr-w td{border-bottom:1px solid #ccc;padding:7px 10px 7px 0;text-align:left}.tr-h{font-size:16px;margin:26px 0 8px}'
export function TradingRecordBody({ r }: { r: TradingRecord }) {
  const line = (label: string, m: TradingRecord['totals']) => <><td style={{ whiteSpace: 'nowrap' }}>{label}</td><td style={num}>{m.days}</td><td style={num}>{dollars(m.sales)}</td><td style={num}>{dollars(m.refunds)}</td><td style={num}>{dollars(m.gst)}</td><td style={num}>{dollars(m.net)}</td><td style={num}>{m.transactions.toLocaleString('en-AU')}</td></>
  return <>
    <h1 style={{ fontSize: 24, margin: 0 }}>{r.business.name}</h1>
    <p style={{ margin: '4px 0 0' }}>Trading record. ABN {r.business.abn ?? 'not recorded'}. GST: {r.business.gst.toLowerCase()}.</p>
    <p style={{ margin: '4px 0 0' }}>Completed sales from {formatAuDate(r.from)} to {formatAuDate(r.to)}, whole months. Made on {formatAuDate(r.made_on)}.</p>
    <p style={small}>These are the shop’s own records in Aria. No accountant or auditor has checked them.</p>
    <h2 className="tr-h">Sales by month</h2>
    <div className="tr-w" tabIndex={0} role="group" aria-label="Sales by month"><table><thead><tr><th>Month</th><th style={num}>Trading days</th><th style={num}>Sales</th><th style={num}>Refunds</th><th style={num}>GST</th><th style={num}>After refunds and GST</th><th style={num}>Number of sales</th></tr></thead>
      <tbody>{r.months.map(m => <tr key={m.label}>{line(m.label, m)}</tr>)}<tr style={{ fontWeight: 700 }}>{line('Total', r.totals)}</tr></tbody></table></div>
    <p style={small}>{r.source}</p>
    <h2 className="tr-h">What to know about these figures</h2>
    <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>{r.gaps.map(g => <li key={g}>{g}</li>)}</ul>
  </>
}
