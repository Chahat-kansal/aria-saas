'use client';
import { useState, useEffect, useCallback } from 'react';
import ReportHeader from '@/components/reports/ReportHeader';
import ReportTable, { Column } from '@/components/reports/ReportTable';
import AriaInsightCard from '@/components/reports/AriaInsightCard';
import { useSharedRange } from '@/components/reports/use-shared-range';
import DateRangePicker, { DateRange, rangeYmd } from '@/components/reports/DateRangePicker'; // FIX-ROUND-6 P2: rangeYmd = the picked calendar day (was toISOString, the previous day on an AU device)
import ExportButtons from '@/components/reports/ExportButtons';
import { fmtAUD, fmtPct } from '@/lib/recharts-theme';
import { track } from '@/lib/analytics';

interface CommRow extends Record<string, unknown> { name: string; total: number; rule: string; commission: number; }
interface Rule { id: string; name: string; text: string; applies_to_pos_users: string[] | null; created_at: string | null; }

const iS: React.CSSProperties = { background: 'var(--bg-input)', border: '1px solid var(--border-default)', borderRadius: 8, padding: '5px 10px', fontSize: 12, color: 'var(--text-primary)', outline: 'none', fontFamily: 'inherit' };
const pBtn = (active: boolean): React.CSSProperties => ({ padding: '5px 12px', borderRadius: 6, border: '1px solid', borderColor: active ? 'var(--violet)' : 'var(--border-default)', background: active ? 'var(--violet-dim)' : 'var(--bg-elevated)', color: active ? 'var(--violet)' : 'var(--text-secondary)', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' });

export default function CommissionReportPage() {
  const [range, setRange] = useSharedRange({ from: new Date(Date.now() - 29 * 86400000), to: new Date(), preset: 'This Month' });
  const [rows, setRows] = useState<CommRow[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [loading, setLoading] = useState(true);
  const [insight, setInsight] = useState<string[] | null>(null);
  const [totalRevenue, setTotalRevenue] = useState(0);
  const [totalCommission, setTotalCommission] = useState(0);
  const [commPct, setCommPct] = useState(0);
  const [showAddRule, setShowAddRule] = useState(false);
  const [newRule, setNewRule] = useState({ name: '', rule_type: 'percentage', rate: '5', min: '', who: '' });
  const [failed, setFailed] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    const from = rangeYmd(range.from);
    const to = rangeYmd(range.to);
    fetch(`/api/pos/reports/commission?from=${from}&to=${to}`)
      .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error); setFailed(null); return d; })
      .then(d => {
        setRows(d.rows ?? []);
        setRules(d.rules ?? []);
        setTotalRevenue(d.totalRevenue ?? 0);
        setTotalCommission(d.totalCommission ?? 0);
        setCommPct(d.commissionPct ?? 0);
        setInsight(d.insight?.bullets ?? null);
        setLoading(false);
        track('report_viewed', { type: 'commission' });
      })
      .catch(e => { setRows([]); setFailed((e as Error).message || 'The report could not be read.'); setLoading(false); });
  }, [range]);

  useEffect(() => { load(); }, [load]);

  const columns: Column[] = [
    { key: 'name', label: 'STAFF', sortable: true, format: (v) => <span style={{ fontWeight: 600 }}>{String(v)}</span> },
    { key: 'total', label: 'SALES TOTAL', align: 'right', sortable: true, format: (v) => fmtAUD(v as number) },
    { key: 'rule', label: 'RULE APPLIED' },
    { key: 'commission', label: 'COMMISSION $', align: 'right', sortable: true, format: (v) => <span style={{ color: '#34D399', fontWeight: 700 }}>{fmtAUD(v as number)}</span> },
  ];

  const totals = { total: totalRevenue, commission: totalCommission };

  return (
    <div style={{ minHeight: '100%', background: 'var(--bg-base)', color: 'var(--text-primary)', fontFamily: "'Manrope',sans-serif" }}>
      <ReportHeader
        title="Commission"
        subtitle="Staff earnings and commission rules"
        filters={<DateRangePicker value={range} onChange={setRange} />}
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => setShowAddRule(true)} style={{ ...pBtn(false), background: 'var(--violet)', color: '#fff', borderColor: 'var(--violet)' }}>+ Add Rule</button>
            <ExportButtons data={rows} reportType="commission" />
          </div>
        }
      />
      <div style={{ padding: '0 24px 24px' }}>
        <AriaInsightCard bullets={insight ?? undefined} loading={loading} />

        {/* Commission summary */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 20 }}>
          {[
            { label: 'Total Revenue', value: fmtAUD(totalRevenue), color: 'var(--text-primary)' },
            { label: 'Total Commission', value: fmtAUD(totalCommission), color: '#34D399' },
            { label: 'Commission %', value: fmtPct(commPct), color: commPct > 15 ? '#F87171' : '#FBBF24' },
          ].map(c => (
            <div key={c.label} style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: '14px 16px', boxShadow: 'var(--shadow-card)' }}>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 6 }}>{c.label}</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: c.color }}>{c.value}</div>
            </div>
          ))}
        </div>

        <ReportTable ask={{ report: 'commission report, ' + rangeYmd(range.from) + ' to ' + rangeYmd(range.to) }} columns={columns} rows={rows} loading={loading} totalsRow={totals} emptyIcon="💰" emptyMessage={failed ?? 'No commission data for this period.'} />

        {/* Rules list */}
        {rules.length > 0 && (
          <div style={{ marginTop: 24 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 10 }}>Active Commission Rules</div>
            <div style={{ background: 'var(--bg-surface)', borderRadius: 10, overflow: 'hidden', boxShadow: 'var(--shadow-card)' }}>
              {rules.map((r, i) => (
                <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px', borderTop: i > 0 ? '1px solid var(--divider)' : 'none', fontSize: 13 }}>
                  <span style={{ color: 'var(--text-primary)' }}>{r.name} — {r.applies_to_pos_users?.length ? r.applies_to_pos_users.join(', ') : 'Everyone'}</span>
                  <span style={{ color: 'var(--violet)', fontWeight: 700 }}>{r.text}</span>
                  <span style={{ color: 'var(--text-secondary)', fontSize: 11 }}>{r.created_at ? 'since ' + new Date(r.created_at).toLocaleDateString('en-AU') : ''}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Add Rule Modal */}
      {showAddRule && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: 'var(--bg-elevated)', borderRadius: 16, padding: 24, width: 400, maxWidth: 'calc(100vw - 32px)', boxShadow: 'var(--shadow-lg)' }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 16, color: 'var(--text-primary)' }}>Add Commission Rule</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>Name</label>
                <input value={newRule.name} onChange={e => setNewRule(p => ({ ...p, name: e.target.value }))} placeholder="Weekend sales" style={iS} />
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>What they earn</label>
                <select value={newRule.rule_type} onChange={e => setNewRule(p => ({ ...p, rule_type: e.target.value }))} style={iS}>
                  <option value="percentage">A percentage of each sale</option>
                  <option value="fixed_per_sale">A fixed amount per sale</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>{newRule.rule_type === 'percentage' ? 'Percent (of the sale total, GST included)' : 'Dollars per sale'}</label>
                <input type="number" min="0" step="0.1" value={newRule.rate} onChange={e => setNewRule(p => ({ ...p, rate: e.target.value }))} style={iS} />
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>Only sales of at least ($, optional)</label>
                <input type="number" min="0" value={newRule.min} onChange={e => setNewRule(p => ({ ...p, min: e.target.value }))} style={iS} />
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}>Who</label>
                <select value={newRule.who} onChange={e => setNewRule(p => ({ ...p, who: e.target.value }))} style={iS}>
                  <option value="">Everyone</option>
                  {rows.filter(r => r.name !== 'Unknown').map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 20, justifyContent: 'flex-end' }}>
              <button onClick={() => setShowAddRule(false)} style={{ ...pBtn(false), padding: '8px 18px' }}>Cancel</button>
              <button onClick={() => {
                // LIVE-REPAIR-5 B8 — surface the route's error instead of closing as if it saved.
                fetch('/api/pos/commission-rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newRule.name.trim(), rule_type: newRule.rule_type, rate: newRule.rate, min_sale_cents: Math.round((Number(newRule.min) || 0) * 100), applies_to_pos_users: newRule.who ? [newRule.who] : null }) })
                  .then(async r => {
                    if (!r.ok) { const d = await r.json().catch(() => ({})) as { error?: string }; alert('Rule not saved: ' + (d.error ?? `HTTP ${r.status}`)); return; }
                    setShowAddRule(false); load();
                  }).catch(() => alert('Rule not saved: network error'));
              }} style={{ ...pBtn(true), padding: '8px 18px', background: 'var(--violet)', color: '#fff', borderColor: 'var(--violet)' }}>Save Rule</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
