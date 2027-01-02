'use client';
import { AskAboutLink } from '@/components/aria/AskAboutLink'
import { RecordStrip } from '@/components/aria/RecordStrip'
import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { LineChart, Line, ResponsiveContainer, Tooltip } from 'recharts';
import EditCustomer from '@/components/pos/EditCustomer';
import AriaInsightCard from '@/components/reports/AriaInsightCard';

interface Customer {
  id: string; name: string; email: string | null; phone: string | null;
  loyalty_points: number; total_spent: number; created_at: string;
  address: string | null; notes: string | null;
  rfm_score?: string | null; segment?: string | null;
  churn_risk?: number | null; predicted_next_visit?: string | null;
  group_name?: string | null;
  abn?: string | null;
  tax_exempt?: boolean;
  tax_exempt_type?: string | null;
  tax_exempt_certificate?: string | null;
  tax_exempt_expires_at?: string | null;
  marketing_consent?: boolean;
  sms_consent?: boolean;
  email_consent?: boolean;
  consent_source?: string | null;
  consent_captured_at?: string | null;
}
interface Sale { id: string; created_at: string; total_amount: number; payment_method: string; sale_number?: string; }

const C = { bg: 'var(--bg-base)', card: 'var(--bg-surface)', border: '#D9D9D9', text: 'var(--text-primary)', muted: 'var(--text-secondary)', dim: 'var(--text-tertiary)', violet: '#006AFF', green: '#00B140', red: '#EF4444', amber: '#F59E0B' };
const TABS = ['Purchase History','Loyalty','Marketing','Notes','Tax Settings'];

const SEGMENT_COLORS: Record<string, string> = {
  Champions: '#00B140', Loyal: '#60A5FA', Promising: '#A78BFA',
  'At Risk': '#FBBF24', Lost: '#F87171', New: '#94A3B8',
};

function initials(name: string) { return name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase(); }
function relTime(d: string) {
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

export default function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('Purchase History');
  const [notes, setNotes] = useState('');
  const [notesSaving, setNotesSaving] = useState(false);
  const [taxForm, setTaxForm] = useState<{ abn: string; tax_exempt: boolean; tax_exempt_type: string; tax_exempt_certificate: string; tax_exempt_expires_at: string }>({ abn: '', tax_exempt: false, tax_exempt_type: '', tax_exempt_certificate: '', tax_exempt_expires_at: '' });
  const [taxSaving, setTaxSaving] = useState(false);
  const [consentForm, setConsentForm] = useState<{ sms_consent: boolean; email_consent: boolean }>({ sms_consent: false, email_consent: false });
  const [consentSaving, setConsentSaving] = useState(false);
  const [insight, setInsight] = useState<string[] | null>(null);
  const [insightLoading, setInsightLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  // The list's Edit button lands here with ?edit=1.
  useEffect(() => { if (new URLSearchParams(window.location.search).get('edit') === '1') setEditing(true); }, []);
  const [showSmsModal, setShowSmsModal] = useState(false);
  const [smsText, setSmsText] = useState('');
  const [smsSending, setSmsSending] = useState(false);
  const [smsResult, setSmsResult] = useState<'sent' | 'error' | null>(null);
  const [ariaSmsLoading, setAriaSmsLoading] = useState(false);
  const [inviteSending, setInviteSending] = useState(false);
  const [inviteMsg, setInviteMsg] = useState<string | null>(null);

  // Loyalty detail — fetched on demand when Loyalty tab is opened
  interface LoyaltyDetail {
    points_balance: number; stamps_count: number; loyalty_tier: string | null
    loyalty_identity_id: string | null; short_code: string | null
    preload_balance: number
    transactions: Array<{ id: string; type: string; points_delta: number; stamps_delta: number | null; reward_redeemed: string | null; created_at: string; sale_id: string | null }>
    loyalty_config: { program_type: string; points_per_dollar: number; stamps_to_reward: number; stamp_reward_text: string; point_value_cents: number } | null
  }
  const [loyaltyDetail, setLoyaltyDetail] = useState<LoyaltyDetail | null>(null);
  const [loyaltyLoading, setLoyaltyLoading] = useState(false);

  const sendLoyaltyInvite = async (channel: 'email' | 'sms') => {
    setInviteSending(true); setInviteMsg(null);
    try {
      const r = await fetch(`/api/pos/customers/${id}/loyalty-invite`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channel }),
      });
      const d = await r.json();
      if (!r.ok || d.error) setInviteMsg(d.error || 'Could not send invite.');
      else setInviteMsg(d.delivered ? `Loyalty invite sent by ${channel}.` : `Invite created — ${channel} delivery is pending.`);
    } catch { setInviteMsg('Could not send invite.'); }
    setInviteSending(false);
  };

  const loadLoyalty = useCallback(async () => {
    if (!id || loyaltyDetail || loyaltyLoading) return;
    setLoyaltyLoading(true);
    try {
      const d = await fetch('/api/pos/loyalty/customer-detail?customer_id=' + id).then(r => r.json());
      if (!d.error) setLoyaltyDetail(d as LoyaltyDetail);
    } catch { /* silent — loyalty data is supplemental */ }
    setLoyaltyLoading(false);
  }, [id, loyaltyDetail, loyaltyLoading]);

  useEffect(() => {
    if (activeTab === 'Loyalty') loadLoyalty();
  }, [activeTab, loadLoyalty]);

  const load = useCallback(() => {
    if (!id) return;
    // Coordinate both fetches; generate insight after both complete
    let custRef: Customer | null = null;
    let salesRef: Sale[] = [];
    let done = 0;

    function tryInsight() {
      done++;
      if (done < 2 || !custRef) return;
      const lastDate = salesRef[0]?.created_at ?? null;
      const daysSince = lastDate ? Math.floor((Date.now() - new Date(lastDate).getTime()) / 86400000) : null;
      const ltvComp = salesRef.reduce((s, sale) => s + (sale.total_amount ?? 0), 0);
      const avgOrd = salesRef.length > 0 ? ltvComp / salesRef.length : 0;
      const predictedDays = custRef.predicted_next_visit
        ? Math.ceil((new Date(custRef.predicted_next_visit).getTime() - Date.now()) / 86400000)
        : null;
      fetch('/api/pos/customers/insight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: custRef.name,
          total_orders: salesRef.length,
          ltv: ltvComp,
          avg_order: avgOrd,
          days_since_last_visit: daysSince,
          segment: custRef.segment ?? 'New',
          churn_risk: custRef.churn_risk ?? 0,
          predicted_next_visit_days: predictedDays,
        }),
      }).then(r => r.json()).then(d => { setInsight(d.bullets ?? null); setInsightLoading(false); })
        .catch(() => setInsightLoading(false));
    }

    fetch(`/api/pos/customers?id=${id}`).then(r => r.json()).then(d => {
      custRef = d.customer ?? null;
      setCustomer(custRef);
      setNotes(custRef?.notes ?? '');
      setTaxForm({ abn: custRef?.abn ?? '', tax_exempt: custRef?.tax_exempt ?? false, tax_exempt_type: custRef?.tax_exempt_type ?? '', tax_exempt_certificate: custRef?.tax_exempt_certificate ?? '', tax_exempt_expires_at: custRef?.tax_exempt_expires_at ?? '' });
      setConsentForm({ sms_consent: !!custRef?.sms_consent, email_consent: !!custRef?.email_consent });
      setLoading(false);
      tryInsight();
    }).catch(() => { setLoading(false); tryInsight(); });

    fetch(`/api/pos/sales?customer_id=${id}&limit=200`).then(r => r.json()).then(d => {
      salesRef = d.sales ?? [];
      setSales(salesRef);
      tryInsight();
    }).catch(() => tryInsight());
  }, [id]);

  useEffect(() => { load(); }, [load]);

  async function getAriaSms() {
    if (!customer) return;
    setAriaSmsLoading(true);
    try {
      const res = await fetch('/api/pos/customers/sms-draft', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customer_name: customer.name, segment: customer.segment ?? 'New', days_since: daysSinceLast, ltv }),
      });
      const d = await res.json();
      if (d.message) setSmsText(d.message.slice(0, 160));
    } catch (e) { console.error('[silent-catch]', e) }
    setAriaSmsLoading(false);
  }

  async function sendSms() {
    if (!customer?.phone || !smsText.trim()) return;
    setSmsSending(true);
    try {
      const res = await fetch('/api/pos/customers/sms', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customer_id: customer.id, message: smsText.trim() }),
      });
      setSmsResult(res.ok ? 'sent' : 'error');
      if (res.ok) { setTimeout(() => { setShowSmsModal(false); setSmsResult(null); setSmsText(''); }, 1500); }
    } catch { setSmsResult('error'); }
    setSmsSending(false);
  }

  async function saveNotes() {
    if (!customer) return;
    setNotesSaving(true);
    await fetch(`/api/pos/customers?id=${customer.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notes }) }).catch(() => {});
    setNotesSaving(false);
  }

  async function saveConsent() {
    if (!customer) return;
    setConsentSaving(true);
    await fetch(`/api/pos/customers?id=${customer.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sms_consent: consentForm.sms_consent, email_consent: consentForm.email_consent }) }).catch(() => {});
    setConsentSaving(false);
    load();
  }

  async function saveTaxSettings() {
    if (!customer) return;
    setTaxSaving(true);
    await fetch(`/api/pos/customers/${customer.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ abn: taxForm.abn || null, tax_exempt: taxForm.tax_exempt, tax_exempt_type: taxForm.tax_exempt_type || null, tax_exempt_certificate: taxForm.tax_exempt_certificate || null, tax_exempt_expires_at: taxForm.tax_exempt_expires_at || null }) }).catch(() => {});
    setTaxSaving(false);
  }

  if (loading) return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%', background: C.bg }}>
      <div style={{ width: 28, height: 28, borderRadius: '50%', border: `2px solid rgba(139,92,246,0.3)`, borderTopColor: C.violet, animation: 'spin 0.7s linear infinite' }} />
    </div>
  );

  if (!customer) return (
    <div style={{ padding: 32, background: C.bg, minHeight: '100%', color: C.text }}>
      <Link href="/pos/customers" style={{ color: C.muted, textDecoration: 'none', fontSize: 13 }}>← Customers</Link>
      <p style={{ marginTop: 24, color: C.muted }}>Customer not found.</p>
    </div>
  );

  const seg = customer.segment ?? 'New';
  const segColor = SEGMENT_COLORS[seg] ?? '#94A3B8';
  const churnRisk = customer.churn_risk ?? 0;
  const churnCssVar = churnRisk > 60 ? 'var(--destructive)' : churnRisk > 30 ? 'var(--warning)' : 'var(--success)';
  const churnLabel = churnRisk > 60 ? 'High' : churnRisk > 30 ? 'Medium' : 'Low';
  const totalOrders = sales.length;
  // Compute LTV directly from fetched sales using total_amount (dollars, no /100)
  const ltv = sales.reduce((sum, s) => sum + (s.total_amount ?? 0), 0);
  const avgOrder = totalOrders > 0 ? ltv / totalOrders : 0;
  const lastSale = sales[0];
  const daysSinceLast = lastSale ? Math.floor((Date.now() - new Date(lastSale.created_at).getTime()) / 86400000) : null;
  const sparkData = [...sales].reverse().map((s, i) => ({ i, v: s.total_amount }));

  return (
    <div style={{ minHeight: '100%', background: C.bg, color: C.text, fontFamily: "'Manrope',sans-serif" }}>
      {editing && <EditCustomer customer={customer} onClose={() => setEditing(false)} onSaved={c => setCustomer({ ...customer, ...c })} />}
      {/* Header */}
      <div style={{ padding: '16px 24px', background: 'var(--bg-surface)', borderBottom: '1px solid var(--divider)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Link href="/pos/customers" style={{ color: C.muted, textDecoration: 'none', fontSize: 13 }}>← Customers</Link>
          <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'var(--violet-dim)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 800, color: C.violet }}>{initials(customer.name)}</div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h1 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>{customer.name}</h1>
              {customer.group_name && <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 99, background: 'var(--violet-dim)', color: C.violet, fontWeight: 700 }}>{customer.group_name}</span>}
              <span style={{ fontSize: 10, padding: '2px 7px', borderRadius: 99, background: `${segColor}22`, color: segColor, fontWeight: 700 }}>{seg}</span>
            </div>
            <div style={{ fontSize: 12, color: C.muted }}>Member since {new Date(customer.created_at).toLocaleDateString('en-AU')}</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <AskAboutLink compact type="customer" id={String(id)} label={customer.name || 'this customer'} />
          <RecordStrip till type="customer" id={String(id)} label={customer.name || 'this customer'} />
          <button onClick={() => setEditing(true)} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid var(--border-default)', background: 'var(--bg-elevated)', color: C.muted, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>✏️ Edit</button>
          {customer.phone && (
            <button onClick={() => { setSmsText(''); setSmsResult(null); setShowSmsModal(true); }} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid var(--border-default)', background: 'var(--bg-elevated)', color: C.muted, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
              💬 Send SMS
            </button>
          )}
          {customer.email && (
            <button onClick={() => sendLoyaltyInvite('email')} disabled={inviteSending} title="Email a set-PIN link so this customer can sign in to their loyalty rewards" style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid var(--border-default)', background: 'var(--bg-elevated)', color: C.muted, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', opacity: inviteSending ? 0.6 : 1 }}>
              🎁 {inviteSending ? 'Sending…' : 'Loyalty invite'}
            </button>
          )}
          {customer.email && customer.phone && (
            <button onClick={() => sendLoyaltyInvite('sms')} disabled={inviteSending} title="Text a set-PIN link to this customer" style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid var(--border-default)', background: 'var(--bg-elevated)', color: C.muted, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', opacity: inviteSending ? 0.6 : 1 }}>
              📲 by SMS
            </button>
          )}
          <Link href={`/pos/terminal?customer_id=${id}`} style={{ padding: '7px 14px', borderRadius: 8, border: `1px solid ${C.violet}`, background: 'rgba(139,92,246,0.12)', color: C.violet, fontSize: 12, fontWeight: 600, textDecoration: 'none' }}>🛒 New Sale</Link>
        </div>
      </div>
      {inviteMsg && <div style={{ padding: '8px 24px', fontSize: 12, color: C.muted }}>{inviteMsg}</div>}

      <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1100 }}>
        <AriaInsightCard bullets={insight ?? undefined} loading={insightLoading} />

        {/* 5 metric cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(160px,1fr))', gap: 12 }}>
          {[
            { label: 'Lifetime Value', value: `A$${ltv.toFixed(0)}`, color: C.violet },
            { label: 'Total Orders', value: String(totalOrders), color: C.text },
            { label: 'Avg Order', value: `A$${avgOrder.toFixed(2)}`, color: C.text },
            { label: 'Last Visit', value: lastSale ? relTime(lastSale.created_at) : 'Never', color: C.text },
            {
              label: 'Predicted Next',
              value: customer.predicted_next_visit ? relTime(customer.predicted_next_visit) : 'Not enough visits',
              color: customer.predicted_next_visit ? C.text : C.dim,
            },
          ].map(m => (
            <div key={m.label} style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: '13px 16px' }}>
              <p style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: C.dim, marginBottom: 5 }}>{m.label}</p>
              <p style={{ fontSize: 18, fontWeight: 700, color: m.color, fontFamily: "'JetBrains Mono',monospace" }}>{m.value}</p>
            </div>
          ))}
        </div>

        {/* Churn risk */}
        <div style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 20 }}>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: C.text }}>Churn Risk</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: churnCssVar }}>{churnLabel} ({churnRisk}%)</span>
            </div>
            <div style={{ height: 8, borderRadius: 4, background: 'var(--bg-overlay)', overflow: 'hidden' }}>
              <div style={{ height: 8, borderRadius: 4, width: `${churnRisk}%`, background: churnCssVar, transition: 'width 600ms' }} />
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 6 }}>
              {churnRisk <= 30 && daysSinceLast !== null && `Risk: Low — likely to return soon · ${daysSinceLast}d since last visit`}
              {churnRisk > 30 && churnRisk <= 60 && daysSinceLast !== null && `Risk: Medium — hasn't visited in ${daysSinceLast} days`}
              {churnRisk > 60 && daysSinceLast !== null && `Risk: High — ${daysSinceLast} days since last visit, intervention needed`}
              {daysSinceLast === null && 'No purchase history'}
            </div>
          </div>
          {sparkData.length >= 2 && (
            <div style={{ width: 120, height: 40, flexShrink: 0 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={sparkData}>
                  <Line type="monotone" dataKey="v" stroke={C.violet} strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Tooltip contentStyle={{ background: 'var(--bg-elevated)', border: 'none', fontSize: 11 }} formatter={(v: unknown) => [`A$${Number(v).toFixed(2)}`, 'Sale']} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', gap: 0, overflowX: 'auto', borderBottom: '1px solid var(--divider)' }}>
          {TABS.map(tab => (
            <button key={tab} onClick={() => setActiveTab(tab)} style={{ flexShrink: 0, whiteSpace: 'nowrap', padding: '9px 18px', border: 'none', borderBottom: `2px solid ${activeTab === tab ? C.violet : 'transparent'}`, background: 'transparent', color: activeTab === tab ? C.violet : C.muted, fontSize: 13, fontWeight: activeTab === tab ? 700 : 400, cursor: 'pointer', fontFamily: 'inherit' }}>
              {tab}
            </button>
          ))}
        </div>

        {/* Purchase History */}
        {activeTab === 'Purchase History' && (
          <div style={{ background: 'var(--bg-surface)', borderRadius: 12, overflow: 'hidden' }}>
            {sales.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: C.dim, fontSize: 13 }}>No purchases on record.</div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: '#006AFF' }}>
                    {['Date','Sale #','Payment','Total'].map(h => (
                      <th key={h} style={{ padding: '10px 14px', fontSize: 12, fontWeight: 700, color: '#fff', textAlign: 'left' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sales.map((s, i) => (
                    <tr key={s.id} style={{ background: i % 2 === 0 ? 'var(--bg-surface)' : 'var(--bg-elevated)' }}>
                      <td style={{ padding: '10px 14px', fontSize: 13 }}>{new Date(s.created_at).toLocaleDateString('en-AU')}</td>
                      <td style={{ padding: '10px 14px', fontSize: 12, fontFamily: "'JetBrains Mono',monospace", color: C.violet }}>{s.sale_number ?? s.id.slice(-8)}</td>
                      <td style={{ padding: '10px 14px', fontSize: 12, color: C.muted, textTransform: 'capitalize' }}>{s.payment_method ?? '—'}</td>
                      <td style={{ padding: '10px 14px', fontSize: 13, fontWeight: 700, fontFamily: "'JetBrains Mono',monospace" }}>A${(s.total_amount ?? 0).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Loyalty */}
        {activeTab === 'Loyalty' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {loyaltyLoading && (
              <div style={{ padding: '20px 0', textAlign: 'center', color: C.muted, fontSize: 13 }}>Loading loyalty data…</div>
            )}
            {!loyaltyLoading && (
              <>
                {/* Stats grid */}
                <div style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: 20, display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: C.dim, marginBottom: 4 }}>Points Balance</div>
                    <div style={{ fontSize: 32, fontWeight: 800, color: '#006AFF', fontFamily: "'JetBrains Mono',monospace" }}>
                      {loyaltyDetail?.points_balance ?? customer.loyalty_points ?? 0}
                    </div>
                  </div>
                  {loyaltyDetail?.loyalty_config && ['stamps','both'].includes(loyaltyDetail.loyalty_config.program_type) && (
                    <div>
                      <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: C.dim, marginBottom: 4 }}>Stamps</div>
                      <div style={{ fontSize: 32, fontWeight: 800, color: C.amber, fontFamily: "'JetBrains Mono',monospace" }}>
                        {loyaltyDetail.stamps_count}/{loyaltyDetail.loyalty_config.stamps_to_reward}
                      </div>
                      {loyaltyDetail.stamps_count >= loyaltyDetail.loyalty_config.stamps_to_reward && (
                        <div style={{ fontSize: 11, color: C.green, fontWeight: 700, marginTop: 2 }}>🎁 {loyaltyDetail.loyalty_config.stamp_reward_text} ready</div>
                      )}
                    </div>
                  )}
                  {loyaltyDetail?.loyalty_tier && (
                    <div>
                      <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: C.dim, marginBottom: 4 }}>Tier</div>
                      <div style={{ fontSize: 20, fontWeight: 800, color: '#C9A37A' }}>{loyaltyDetail.loyalty_tier}</div>
                    </div>
                  )}
                  {loyaltyDetail && loyaltyDetail.preload_balance > 0 && (
                    <div>
                      <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: C.dim, marginBottom: 4 }}>Store Credit</div>
                      <div style={{ fontSize: 32, fontWeight: 800, color: '#0EA5E9', fontFamily: "'JetBrains Mono',monospace" }}>
                        {'$' + loyaltyDetail.preload_balance.toFixed(2)}
                      </div>
                    </div>
                  )}
                  <div>
                    <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: C.dim, marginBottom: 4 }}>RFM</div>
                    <div style={{ fontSize: 20, fontWeight: 800, color: segColor }}>{seg}</div>
                    {customer.rfm_score && <div style={{ fontSize: 11, color: C.dim, marginTop: 2 }}>{customer.rfm_score}</div>}
                  </div>
                </div>

                {/* Wallet barcode code */}
                {loyaltyDetail?.short_code && (
                  <div style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: '14px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div>
                      <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: C.dim, marginBottom: 4 }}>Wallet Barcode Code</div>
                      <div style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 18, fontWeight: 700, color: C.text, letterSpacing: '0.15em' }}>
                        {loyaltyDetail.short_code.slice(0, 4) + ' ' + loyaltyDetail.short_code.slice(4)}
                      </div>
                    </div>
                    <div style={{ fontSize: 11, color: C.dim }}>CODE128C</div>
                  </div>
                )}

                {/* Redemption + earn history */}
                {loyaltyDetail && loyaltyDetail.transactions.length > 0 && (
                  <div style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: '14px 20px' }}>
                    <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: C.dim, marginBottom: 10 }}>Loyalty History</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {loyaltyDetail.transactions.map(t => {
                        const isEarn = t.type === 'earn' || t.points_delta > 0
                        const label = t.reward_redeemed
                          ? ('Redeemed: ' + t.reward_redeemed)
                          : isEarn
                            ? ('+' + t.points_delta + ' pts earned')
                            : (t.points_delta + ' pts redeemed')
                        return (
                          <div key={t.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 0', borderBottom: '1px solid var(--divider)' }}>
                            <div>
                              <div style={{ fontSize: 12, color: C.text, fontWeight: 600 }}>{label}</div>
                              <div style={{ fontSize: 10, color: C.dim }}>{new Date(t.created_at).toLocaleDateString('en-AU')}</div>
                            </div>
                            <div style={{ fontSize: 12, fontWeight: 700, color: isEarn ? C.green : C.amber }}>
                              {isEarn ? '+' : ''}{t.points_delta}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* No loyalty record yet */}
                {loyaltyDetail && !loyaltyDetail.loyalty_identity_id && (
                  <div style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: 20, textAlign: 'center' }}>
                    <div style={{ fontSize: 13, color: C.muted, marginBottom: 12 }}>This customer has not yet joined the loyalty programme.</div>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                      {customer.email && (
                        <button onClick={() => sendLoyaltyInvite('email')} disabled={inviteSending}
                          style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: C.violet, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', opacity: inviteSending ? 0.6 : 1 }}>
                          🎁 Email invite
                        </button>
                      )}
                      {customer.phone && (
                        <button onClick={() => sendLoyaltyInvite('sms')} disabled={inviteSending}
                          style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: C.violet, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', opacity: inviteSending ? 0.6 : 1 }}>
                          📲 SMS invite
                        </button>
                      )}
                    </div>
                    {inviteMsg && <div style={{ fontSize: 12, color: C.muted, marginTop: 8 }}>{inviteMsg}</div>}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Marketing consent — CONSENT-COLLECTION-1 */}
        {activeTab === 'Marketing' && (
          <div style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 12, color: C.muted }}>Express opt-in per channel. Toggling re-records consent with today&apos;s date (provenance: staff_update). Marketing is only ever sent on an explicit opt-in.</div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, cursor: 'pointer' }}>
              <input type="checkbox" checked={consentForm.sms_consent} onChange={e => setConsentForm(f => ({ ...f, sms_consent: e.target.checked }))} />
              Receive offers by SMS
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, cursor: 'pointer' }}>
              <input type="checkbox" checked={consentForm.email_consent} onChange={e => setConsentForm(f => ({ ...f, email_consent: e.target.checked }))} />
              Receive offers by email
            </label>
            <div style={{ fontSize: 11, color: C.dim }}>
              {customer.consent_source ? `Source: ${customer.consent_source}` : 'No consent record'}{customer.consent_captured_at ? ` · captured ${new Date(customer.consent_captured_at).toLocaleDateString('en-AU')}` : ''}
            </div>
            <button onClick={saveConsent} disabled={consentSaving}
              style={{ alignSelf: 'flex-start', padding: '8px 20px', borderRadius: 8, border: 'none', background: C.violet, color: '#fff', fontSize: 13, fontWeight: 700, cursor: consentSaving ? 'not-allowed' : 'pointer', fontFamily: 'inherit', opacity: consentSaving ? 0.6 : 1 }}>
              {consentSaving ? 'Saving…' : 'Save Consent'}
            </button>
          </div>
        )}

        {/* Notes */}
        {activeTab === 'Notes' && (
          <div style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: 20 }}>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={6}
              placeholder="Add notes about this customer…"
              style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-default)', color: C.text, borderRadius: 8, padding: '10px 12px', fontSize: 13, outline: 'none', fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box', marginBottom: 12 }} />
            <button onClick={saveNotes} disabled={notesSaving}
              style={{ padding: '8px 20px', borderRadius: 8, border: 'none', background: C.violet, color: '#fff', fontSize: 13, fontWeight: 700, cursor: notesSaving ? 'not-allowed' : 'pointer', fontFamily: 'inherit', opacity: notesSaving ? 0.6 : 1 }}>
              {notesSaving ? 'Saving…' : 'Save Notes'}
            </button>
          </div>
        )}

        {/* Tax Settings */}
        {activeTab === 'Tax Settings' && (
          <div style={{ background: 'var(--bg-surface)', borderRadius: 12, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: C.dim, marginBottom: 5 }}>ABN (Australian Business Number)</label>
              <input value={taxForm.abn} onChange={e => setTaxForm(f => ({ ...f, abn: e.target.value }))} placeholder="e.g. 12 345 678 901" maxLength={14}
                style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-default)', color: C.text, borderRadius: 8, padding: '9px 12px', fontSize: 13, outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box' }} />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, cursor: 'pointer' }}>
              <input type="checkbox" checked={taxForm.tax_exempt} onChange={e => setTaxForm(f => ({ ...f, tax_exempt: e.target.checked }))} />
              Tax exempt customer
            </label>
            {taxForm.tax_exempt && (
              <>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: C.dim, marginBottom: 5 }}>Exemption type</label>
                  <select value={taxForm.tax_exempt_type} onChange={e => setTaxForm(f => ({ ...f, tax_exempt_type: e.target.value }))}
                    style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-default)', color: C.text, borderRadius: 8, padding: '9px 12px', fontSize: 13, outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box' }}>
                    <option value="">— Select —</option>
                    <option value="abn_holder">ABN holder</option>
                    <option value="charity">Charity</option>
                    <option value="diplomatic">Diplomatic</option>
                    <option value="government">Government</option>
                    <option value="export">Export buyer</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: C.dim, marginBottom: 5 }}>Certificate / reference</label>
                  <input value={taxForm.tax_exempt_certificate} onChange={e => setTaxForm(f => ({ ...f, tax_exempt_certificate: e.target.value }))} placeholder="Cert ID or URL"
                    style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-default)', color: C.text, borderRadius: 8, padding: '9px 12px', fontSize: 13, outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: C.dim, marginBottom: 5 }}>Exemption expires</label>
                  <input type="date" value={taxForm.tax_exempt_expires_at} onChange={e => setTaxForm(f => ({ ...f, tax_exempt_expires_at: e.target.value }))}
                    style={{ background: 'var(--bg-input)', border: '1px solid var(--border-default)', color: C.text, borderRadius: 8, padding: '9px 12px', fontSize: 13, outline: 'none', fontFamily: 'inherit' }} />
                </div>
              </>
            )}
            <button onClick={saveTaxSettings} disabled={taxSaving}
              style={{ alignSelf: 'flex-start', padding: '8px 20px', borderRadius: 8, border: 'none', background: C.violet, color: '#fff', fontSize: 13, fontWeight: 700, cursor: taxSaving ? 'not-allowed' : 'pointer', fontFamily: 'inherit', opacity: taxSaving ? 0.6 : 1 }}>
              {taxSaving ? 'Saving…' : 'Save Tax Settings'}
            </button>
          </div>
        )}
      </div>

      {/* M92 */}
      <div style={{ padding: '0 24px 24px' }}><Link href={`/dashboard/customers/privacy?customer=${id}`} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, color: 'var(--text-secondary)', fontSize: 14, textDecoration: 'underline' }}>What we keep about them: see it, copy it, remove it</Link></div>

      {showSmsModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: 'var(--bg-elevated)', borderRadius: 16, padding: 28, maxWidth: 420, width: '92%', boxShadow: 'var(--shadow-lg)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Send SMS to {customer.name}</h3>
              <button onClick={() => setShowSmsModal(false)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: 18 }}>×</button>
            </div>
            <div style={{ fontSize: 12, color: C.muted, marginBottom: 12 }}>To: {customer.phone}</div>
            <textarea
              value={smsText}
              onChange={e => setSmsText(e.target.value.slice(0, 160))}
              rows={4}
              placeholder="Type your message…"
              style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border-default)', color: C.text, borderRadius: 8, padding: '10px 12px', fontSize: 13, outline: 'none', fontFamily: 'inherit', resize: 'none', boxSizing: 'border-box', marginBottom: 6 }}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, fontSize: 11, color: C.dim }}>
              <button onClick={getAriaSms} disabled={ariaSmsLoading} style={{ background: 'none', border: 'none', color: C.violet, cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: 'inherit', padding: 0 }}>
                {ariaSmsLoading ? 'Writing…' : '✨ Let Aria write it'}
              </button>
              <span style={{ color: smsText.length > 140 ? '#FBBF24' : C.dim }}>{smsText.length}/160</span>
            </div>
            {smsResult === 'sent' && <div style={{ marginBottom: 12, color: '#00B140', fontSize: 13, fontWeight: 600 }}>✓ SMS sent</div>}
            {smsResult === 'error' && <div style={{ marginBottom: 12, color: '#F87171', fontSize: 13 }}>Send failed — please try again.</div>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={() => setShowSmsModal(false)} style={{ flex: 1, padding: '10px', borderRadius: 9, border: '1px solid var(--border-default)', background: 'transparent', color: C.text, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Cancel</button>
              <button onClick={sendSms} disabled={smsSending || !smsText.trim()} style={{ flex: 2, padding: '10px', borderRadius: 9, border: 'none', background: smsText.trim() ? C.violet : 'var(--bg-elevated)', color: smsText.trim() ? '#fff' : C.dim, fontSize: 13, fontWeight: 700, cursor: (!smsText.trim() || smsSending) ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}>
                {smsSending ? 'Sending…' : 'Send SMS'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
