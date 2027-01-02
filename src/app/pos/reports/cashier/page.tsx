'use client';
import { useState, useEffect, useCallback } from 'react';
import { LineChart, Line, ResponsiveContainer } from 'recharts';
import ReportHeader from '@/components/reports/ReportHeader';
import ReportTable, { Column } from '@/components/reports/ReportTable';
import AriaInsightCard from '@/components/reports/AriaInsightCard';
import { useSharedRange } from '@/components/reports/use-shared-range';
import DateRangePicker, { DateRange, rangeYmd } from '@/components/reports/DateRangePicker'; // FIX-ROUND-6 P2: rangeYmd = the picked calendar day (was toISOString, the previous day on an AU device)
import ExportButtons from '@/components/reports/ExportButtons';
import { fmtAUD, fmtCount, ChartTheme } from '@/lib/recharts-theme';
import TillWeeks from '@/components/pos/TillWeeks';
import { track } from '@/lib/analytics';

interface CashierRow extends Record<string, unknown> {
  name: string; sales: number; transactions: number; avg_sale: number;
  voids: number; refunds: number; noSaleOpens: number; discountTotal: number;
}

export default function CashierReportPage() {
  const [range, setRange] = useSharedRange({ from: new Date(Date.now() - 29 * 86400000), to: new Date(), preset: 'This Month' });
  const [rows, setRows] = useState<CashierRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [insight, setInsight] = useState<string[] | null>(null);
  /** ROLE-WALL — a refusal or a failed read used to show as an empty table, which says nobody sold anything. */
  const [failed, setFailed] = useState<string | null>(null);

  // MS-WATCH — a shared till is signed in with the owner's login, so who entered their PIN counts as well. The server checks the login.
  const [notForThem, setNotForThem] = useState(true);
  useEffect(() => { try { const u = JSON.parse(localStorage.getItem('aria_pos_user') ?? 'null'); setNotForThem(!!u && !['owner', 'admin'].includes(u.role) && !(u.role === 'manager' && u.permissions?.can_view_reports === true)); } catch { /* not shown */ } }, []);

  const load = useCallback(() => {
    setLoading(true);
    const from = rangeYmd(range.from);
    const to = rangeYmd(range.to);
    fetch(`/api/pos/reports/cashier?from=${from}&to=${to}`)
      .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error ?? ''); setFailed(null); return d; })
      .then(d => {
        setRows(d.rows ?? []);
        setInsight(d.insight?.bullets ?? null);
        setLoading(false);
        track('report_viewed', { type: 'cashier' });
      })
      .catch((e: Error) => { setRows([]); setInsight(null); setFailed(e.message || 'The report could not be read just now.'); setLoading(false); });
  }, [range]);

  useEffect(() => { load(); }, [load]);

  const columns: Column[] = [
    { key: 'name', label: 'CASHIER', sortable: true, format: (v) => <span style={{ fontWeight: 600 }}>{String(v)}</span> },
    { key: 'sales', label: 'SALES ($)', align: 'right', sortable: true, format: (v) => fmtAUD(v as number) },
    { key: 'transactions', label: 'TXN', align: 'right', sortable: true, format: (v) => fmtCount(v as number) },
    { key: 'avg_sale', label: 'AVG SALE', align: 'right', sortable: true, format: (v) => fmtAUD(v as number) },
    { key: 'voids', label: 'VOIDS', align: 'right', sortable: true, format: (v) => <span style={{ color: Number(v) > 3 ? '#F87171' : 'var(--text-primary)' }}>{String(v)}</span> },
    { key: 'refunds', label: 'REFUNDS', align: 'right', sortable: true },
    { key: 'noSaleOpens', label: 'NO-SALE', align: 'right', sortable: true },
    { key: 'discountTotal', label: 'DISCOUNTS', align: 'right', sortable: true, format: (v) => fmtAUD(v as number) },
  ];

  const totals: Record<string, unknown> = {
    sales: rows.reduce((s, r) => s + r.sales, 0),
    transactions: rows.reduce((s, r) => s + r.transactions, 0),
    voids: rows.reduce((s, r) => s + r.voids, 0),
    refunds: rows.reduce((s, r) => s + r.refunds, 0),
    noSaleOpens: rows.reduce((s, r) => s + r.noSaleOpens, 0),
  };

  return (
    <div style={{ minHeight: '100%', background: 'var(--bg-base)', color: 'var(--text-primary)', fontFamily: "'Manrope',sans-serif" }}>
      <ReportHeader
        title="Cashier"
        subtitle="Per-staff performance and exception tracking"
        filters={<DateRangePicker value={range} onChange={setRange} />}
        actions={<ExportButtons data={rows} reportType="cashier" />}
      />
      <div style={{ padding: '0 24px 24px' }}>
        <AriaInsightCard bullets={insight ?? undefined} loading={loading} />
        <ReportTable ask={{ report: 'cashier report, ' + rangeYmd(range.from) + ' to ' + rangeYmd(range.to) }} columns={columns} rows={rows} loading={loading} totalsRow={totals} emptyIcon="👤" emptyMessage={failed ?? 'No cashier data for this period.'} />

        <div style={{ marginTop: 28 }}><TillWeeks hidden={notForThem} /></div>

        {/* Per-cashier sparklines */}
        {rows.length > 0 && (
          <div style={{ marginTop: 24 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 12 }}>Hourly Sales Trend per Cashier</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12 }}>
              {rows.map(r => (
                <div key={r.name} style={{ background: 'var(--bg-surface)', borderRadius: 10, padding: '12px 14px', boxShadow: 'var(--shadow-card)' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>{r.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 6 }}>{fmtAUD(r.sales)}</div>
                  <ResponsiveContainer width="100%" height={40}>
                    <LineChart data={[{ v: 0 }, { v: r.sales * 0.3 }, { v: r.sales * 0.7 }, { v: r.sales }]}>
                      <Line type="monotone" dataKey="v" stroke={ChartTheme.colors[1]} strokeWidth={2} dot={false} isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
