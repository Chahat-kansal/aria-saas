'use client'
/** M110 — the lender pack on paper: print it or save it as a PDF from the browser, or take the months as a spreadsheet. Nothing is sent anywhere. */
import { Suspense, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { csvCell } from '@/lib/customers/csv-columns'
import { formatAuDate } from '@/lib/date-au'
import { dollars } from '@/lib/money/made'
import type { LenderPack } from '@/lib/money/lender-pack'

const button = { minHeight: 44, padding: '0 18px', fontSize: 15, fontFamily: 'inherit', background: '#fff', border: '1px solid #000', borderRadius: 6, cursor: 'pointer' } as const
const num = { textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } as const
const small = { fontSize: 12, color: '#444', margin: '6px 0 0', lineHeight: 1.5 } as const

function monthsCsv(p: LenderPack): string {
  const head = ['Month', 'Sales', 'Refunds', 'GST', 'Sales less refunds and GST', 'Number of sales', 'Supplier bills', 'Other expenses', 'Wages and super'], line = (l: string, m: LenderPack['totals']) => [l, m.sales, m.refunds, m.gst, m.net, m.transactions, m.bills, m.expenses, m.wages ?? 'Not recorded']
  return '\uFEFF' + [head, ...p.months.map(m => line(m.label, m)), line('Total', p.totals)].map(r => r.map(csvCell).join(',')).join('\n')
}
function Pack() {
  const q = useSearchParams(), id = q.get('business_id') ?? '', [months, setMonths] = useState(12), [d, setD] = useState<LenderPack | null>(null), [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    setD(null); setError(null)
    try {
      const r = await fetch(`/api/money/lender-pack?business_id=${encodeURIComponent(id)}&months=${months}`), j = await r.json().catch(() => null) as LenderPack & { reason?: string; error?: string } | null
      if (!r.ok || !j) throw new Error(r.status === 403 ? 'Only the business owner can make this pack.' : 'The pack could not be made just now. None of it is shown, so nothing is missing without you knowing.')
      setD(j)
    } catch (e) { setError((e as Error).message) }
  }, [id, months])
  useEffect(() => { void load() }, [load])
  const save = () => { if (!d) return; const u = URL.createObjectURL(new Blob([monthsCsv(d)], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a'); a.href = u; a.download = `lender-pack-${d.from}-to-${d.to}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000) }
  return (
    <div style={{ background: '#fff', color: '#000', minHeight: '100vh', fontFamily: 'Arial, sans-serif', fontSize: 14, padding: '24px 16px', boxSizing: 'border-box' }}>
      <style>{'@page{size:A4 portrait;margin:14mm}@media print{.no-print{display:none!important}.lp{overflow:visible!important}}.lp{overflow-x:auto}.lp table{border-collapse:collapse;width:100%;font-size:12px}.lp th,.lp td{border-bottom:1px solid #ccc;padding:6px 8px 6px 0;text-align:left;vertical-align:top}.lp tr{break-inside:avoid}.lp-s{margin-top:26px}.lp-s h2{font-size:17px;margin:0 0 8px;break-after:avoid}'}</style>
      <div style={{ maxWidth: 820, margin: '0 auto' }}>
        <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 22 }}>
          <select aria-label="How many months" value={months} onChange={e => setMonths(Number(e.target.value))} style={button}><option value={6}>Last 6 months</option><option value={12}>Last 12 months</option><option value={24}>Last 24 months</option></select>
          <button type="button" style={button} disabled={!d} onClick={() => window.print()}>Print or save as PDF</button>
          <button type="button" style={button} disabled={!d} onClick={save}>Months as a spreadsheet</button>
        </div>
        {error ? <p role="alert">{error} <button type="button" style={button} onClick={() => void load()}>Try again</button></p> : !d ? <p role="status">Adding up your records. A busy shop can take a minute…</p> : <Body d={d} />}
      </div>
    </div>
  )
}
function Body({ d }: { d: LenderPack }) {
  const t = d.totals, money = (n: number | null) => n === null ? 'Not recorded' : dollars(n)
  return <>
    <h1 style={{ fontSize: 24, margin: 0 }}>{d.business.name}</h1>
    <p style={{ margin: '4px 0 0' }}>ABN {d.business.abn ?? 'not recorded'}. GST: {d.business.gst.toLowerCase()}.</p>
    <p style={{ margin: '4px 0 0' }}>Business figures from {formatAuDate(d.from)} to {formatAuDate(d.to)}, whole months. Made on {formatAuDate(d.made_on)} from the shop’s own records in Aria.</p>
    <p style={small}>These are records, not audited accounts, a tax return or advice. Each part says where it came from, and the last part says what is missing.</p>

    <section className="lp-s"><h2>Sales by month</h2><div className="lp"><table><thead><tr><th>Month</th><th style={num}>Sales</th><th style={num}>Refunds</th><th style={num}>GST</th><th style={num}>After refunds and GST</th><th style={num}>Number</th></tr></thead>
      <tbody>{d.months.map(m => <tr key={m.month}><td>{m.label}</td><td style={num}>{dollars(m.sales)}</td><td style={num}>{dollars(m.refunds)}</td><td style={num}>{dollars(m.gst)}</td><td style={num}>{dollars(m.net)}</td><td style={num}>{m.transactions.toLocaleString('en-AU')}</td></tr>)}
        <tr style={{ fontWeight: 700 }}><td>Total</td><td style={num}>{dollars(t.sales)}</td><td style={num}>{dollars(t.refunds)}</td><td style={num}>{dollars(t.gst)}</td><td style={num}>{dollars(t.net)}</td><td style={num}>{t.transactions.toLocaleString('en-AU')}</td></tr></tbody></table></div><p style={small}>{d.sources.sales}</p></section>

    <section className="lp-s"><h2>Spending by month</h2><div className="lp"><table><thead><tr><th>Month</th><th style={num}>Supplier bills</th><th style={num}>Other expenses</th><th style={num}>Wages and super</th></tr></thead>
      <tbody>{d.months.map(m => <tr key={m.month}><td>{m.label}</td><td style={num}>{dollars(m.bills)}</td><td style={num}>{dollars(m.expenses)}</td><td style={num}>{money(m.wages)}</td></tr>)}
        <tr style={{ fontWeight: 700 }}><td>Total</td><td style={num}>{dollars(t.bills)}</td><td style={num}>{dollars(t.expenses)}</td><td style={num}>{money(t.wages)}</td></tr></tbody></table></div><p style={small}>{d.sources.spending}</p>
      {d.monthly_list.length > 0 && <p style={{ margin: '10px 0 0' }}>Monthly costs on the owner’s list today: {d.monthly_list.map(x => `${x.label} ${dollars(x.monthly)}`).join(', ')}.</p>}</section>

    <section className="lp-s"><h2>GST by quarter</h2><div className="lp"><table><thead><tr><th>Quarter</th><th style={num}>On sales</th><th style={num}>On supplier bills</th><th>BAS</th></tr></thead>
      <tbody>{d.quarters.map(q => <tr key={q.label}><td>{q.label}{q.whole ? '' : ' (part of it)'}</td><td style={num}>{dollars(q.gst_on_sales)}</td><td style={num}>{dollars(q.gst_on_bills)}</td><td>{q.bas}</td></tr>)}</tbody></table></div><p style={small}>{d.sources.gst}</p></section>

    <section className="lp-s"><h2>Bills owing</h2><p style={{ margin: 0 }}>{d.bills.list.length ? <><b>{dollars(d.bills.total)}</b> on {d.bills.list.length} {d.bills.list.length === 1 ? 'bill' : 'bills'}, {dollars(d.bills.late)} of it overdue.</> : 'No unpaid supplier bills are recorded.'}</p>
      {d.bills.list.length > 0 && <div className="lp"><table><thead><tr><th>Supplier</th><th>Due</th><th style={num}>Amount</th></tr></thead><tbody>{d.bills.list.map((b, i) => <tr key={i}><td>{b.supplier}</td><td>{b.due ? formatAuDate(b.due) + (b.late ? ', overdue' : '') : 'No date recorded'}</td><td style={num}>{dollars(b.amount)}</td></tr>)}</tbody></table></div>}<p style={small}>{d.sources.bills}</p></section>

    <section className="lp-s"><h2>Cash position</h2><p style={{ margin: 0 }}>{d.cash ? <><b>{dollars(d.cash.balance)}</b>{d.cash.as_of ? ` on ${formatAuDate(d.cash.as_of)}` : ', date not recorded'}</> : 'Not known'}</p><p style={small}>{d.sources.cash}</p></section>

    <section className="lp-s"><h2>What is missing</h2><ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>{d.gaps.map(g => <li key={g}>{g}</li>)}</ul></section>
  </>
}
export default function LenderPackPage() { return <Suspense fallback={null}><Pack /></Suspense> }
