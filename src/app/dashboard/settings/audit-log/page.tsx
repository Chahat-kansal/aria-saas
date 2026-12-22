'use client';
import { useState, useEffect, useCallback } from 'react';
import { useBusinessContext } from '@/components/providers/BusinessProvider';
import { supabase } from '@/lib/supabase';
import { AuDateInput } from '@/components/ui/AuDateInput';

interface AuditLog {
  id: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  ip_address: string | null;
  user_agent: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

const ACTION_LABELS: Record<string, { label: string; color: string }> = {
  'visa_client.viewed':       { label: 'Client viewed',     color: 'text-blue-400 bg-blue-400/10' },
  'visa_client.created':      { label: 'Client created',    color: 'text-[#1D9E75] bg-[rgba(29,158,117,0.1)]' },
  'visa_client.updated':      { label: 'Client updated',    color: 'text-amber-400 bg-amber-400/10' },
  'visa_client.deleted':      { label: 'Client deleted',    color: 'text-red-400 bg-red-400/10' },
  'visa_document.uploaded':   { label: 'Doc uploaded',      color: 'text-[#1D9E75] bg-[rgba(29,158,117,0.1)]' },
  'visa_document.downloaded': { label: 'Doc downloaded',    color: 'text-blue-400 bg-blue-400/10' },
  'visa_document.deleted':    { label: 'Doc deleted',       color: 'text-red-400 bg-red-400/10' },
  'business.switched':        { label: 'Business switch',   color: 'text-purple-400 bg-purple-400/10' },
  'auth.login':               { label: 'Login',             color: 'text-[rgba(255,255,255,0.5)] bg-[rgba(255,255,255,0.06)]' },
  'auth.logout':              { label: 'Logout',            color: 'text-[rgba(255,255,255,0.5)] bg-[rgba(255,255,255,0.06)]' },
  'data.exported':            { label: 'Data export',       color: 'text-amber-400 bg-amber-400/10' },
  'data.deletion_requested':  { label: 'Deletion request',  color: 'text-red-400 bg-red-400/10' },
  // SCAM-3/5 — sign-in sightings and the alerts they raise.
  'auth.session_seen':          { label: 'Sign-in seen',      color: 'text-[rgba(255,255,255,0.5)] bg-[rgba(255,255,255,0.06)]' },
  'security.new_sign_in_alert': { label: 'Sign-in alert',     color: 'text-red-400 bg-red-400/10' },
  'security.export_alert':      { label: 'Export alert',      color: 'text-red-400 bg-red-400/10' },
};

// SCAM-4 — the readable feed (who did what, from where, when) over audit_logs + activity_log,
// served owner-only by /api/security/activity. The raw table below is kept exactly as it was.
interface FeedItem {
  id: string;
  at: string;
  category: 'sign_in' | 'export' | 'view' | 'change' | 'security_alert' | 'operations';
  who: string;
  what: string;
  where: string | null;
  flagged: boolean;
}

const FEED_FILTERS: Array<{ key: string; label: string }> = [
  { key: '', label: 'Everything' },
  { key: 'sign_in', label: 'Sign-ins' },
  { key: 'export', label: 'Exports' },
  { key: 'security_alert', label: 'Alerts' },
  { key: 'change', label: 'Changes' },
  { key: 'view', label: 'Views' },
  { key: 'operations', label: 'Day-to-day' },
];

const ACTION_TYPES = Object.keys(ACTION_LABELS);

export default function AuditLogPage() {
  const { business } = useBusinessContext();
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterAction, setFilterAction] = useState('');
  const [filterDate, setFilterDate] = useState('');

  const load = useCallback(async () => {
    if (!business?.id) return;
    setLoading(true);

    let query = supabase
      .from('audit_logs')
      .select('*')
      .eq('business_id', business.id)
      .order('created_at', { ascending: false })
      .limit(500);

    if (filterAction) query = query.eq('action', filterAction);
    if (filterDate) query = query.gte('created_at', new Date(filterDate).toISOString());

    const { data } = await query;
    setLogs((data ?? []) as AuditLog[]);
    setLoading(false);
  }, [business?.id, filterAction, filterDate]);

  useEffect(() => { load(); }, [load]);

  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [feedFilter, setFeedFilter] = useState('');
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState<string | null>(null);

  useEffect(() => {
    if (!business?.id) return;
    let cancelled = false;
    setFeedLoading(true);
    setFeedError(null);
    fetch('/api/security/activity?limit=200' + (feedFilter ? '&category=' + feedFilter : ''))
      .then(async r => {
        const d = await r.json().catch(() => ({}));
        if (cancelled) return;
        if (!r.ok) { setFeedError(r.status === 400 ? 'Only the business owner can see the activity log.' : (d.error ?? 'Could not load activity.')); setFeed([]); }
        else setFeed((d.items ?? []) as FeedItem[]);
      })
      .catch(() => { if (!cancelled) setFeedError('Could not load activity.'); })
      .finally(() => { if (!cancelled) setFeedLoading(false); });
    return () => { cancelled = true; };
  }, [business?.id, feedFilter]);

  function exportCsv() {
    if (logs.length === 0) return;
    const header = ['Timestamp', 'Action', 'Resource Type', 'Resource ID', 'IP Address', 'User Agent'].join(',');
    const rows = logs.map(l => [
      new Date(l.created_at).toLocaleString('en-AU'),
      l.action,
      l.resource_type,
      l.resource_id ?? '',
      l.ip_address ?? '',
      `"${(l.user_agent ?? '').replace(/"/g, '""')}"`,
    ].join(','));
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `aria-audit-log-${business?.id}-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
  }

  return (
    <div className="flex-1 overflow-y-auto bg-[#0d0d14] min-h-screen">
      <div className="max-w-4xl mx-auto px-6 py-8">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-xl font-semibold text-white mb-1">Audit Log</h1>
            <p className="text-sm text-[rgba(255,255,255,0.55)]">
              {/* FIX-HONESTY-1 — said "Required by MARA Code of Conduct": that is the code for registered
                  migration agents, nothing to do with a café or shop, and "all data access" overstated
                  what is recorded. */}
              A record of changes and account activity in Aria. Export it for your accountant or for compliance reporting.
            </p>
          </div>
          <button
            onClick={exportCsv}
            disabled={logs.length === 0}
            className="text-[12px] font-semibold px-4 py-2 rounded-xl bg-[rgba(255,255,255,0.06)] border border-[rgba(255,255,255,0.1)] text-[rgba(255,255,255,0.7)] hover:text-white hover:bg-[rgba(255,255,255,0.09)] transition-colors disabled:opacity-40"
          >
            Export CSV
          </button>
        </div>

        {/* SCAM-4 — readable activity */}
        <div className="mb-10">
          <h2 className="text-sm font-semibold text-white mb-1">Who did what</h2>
          <p className="text-[12px] text-[rgba(255,255,255,0.55)] mb-4">
            Sign-ins, exports, changes and alerts on your account — newest first. Anything unusual is marked. If you don&apos;t recognise something, go to{' '}
            <a href="/profile" className="underline text-[rgba(255,255,255,0.7)] hover:text-white">Account security</a>.
          </p>
          <div className="flex flex-wrap gap-2 mb-4">
            {FEED_FILTERS.map(f => (
              <button
                key={f.key || 'all'}
                onClick={() => setFeedFilter(f.key)}
                className={`text-[11px] font-semibold px-3 py-1.5 rounded-full border transition-colors ${
                  feedFilter === f.key
                    ? 'bg-[rgba(29,158,117,0.15)] border-[rgba(29,158,117,0.4)] text-[#1D9E75]'
                    : 'bg-[rgba(255,255,255,0.04)] border-[rgba(255,255,255,0.08)] text-[rgba(255,255,255,0.55)] hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          {feedLoading ? (
            <div className="flex justify-center py-8">
              <div className="w-5 h-5 rounded-full border-2 border-[#1D9E75] border-t-transparent animate-spin" />
            </div>
          ) : feedError ? (
            <div className="text-[12px] text-red-400 py-4">{feedError}</div>
          ) : feed.length === 0 ? (
            <div className="text-center py-8 text-[rgba(255,255,255,0.5)] text-sm">Nothing recorded yet for this filter.</div>
          ) : (
            <ul className="bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)] rounded-2xl divide-y divide-[rgba(255,255,255,0.04)]">
              {feed.map(item => (
                <li key={item.id} className="px-4 py-3 flex items-start gap-3">
                  <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${item.flagged ? 'bg-red-400' : 'bg-[rgba(255,255,255,0.15)]'}`} aria-hidden />
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] text-[rgba(255,255,255,0.85)]">
                      <span className="font-semibold text-white">{item.who}</span> · {item.what}
                      {item.flagged && <span className="ml-2 inline-block whitespace-nowrap text-[10px] font-semibold px-2 py-0.5 rounded-full text-red-400 bg-red-400/10">Check this</span>}
                    </p>
                    {item.where && <p className="text-[11px] text-[rgba(255,255,255,0.55)] mt-0.5">{item.where}</p>}
                  </div>
                  <span className="text-[11px] text-[rgba(255,255,255,0.55)] whitespace-nowrap">
                    {new Date(item.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <h2 className="text-sm font-semibold text-white mb-3">Raw audit records</h2>

        {/* Filters */}
        <div className="flex flex-wrap gap-3 mb-5">
          <select
            value={filterAction}
            onChange={e => setFilterAction(e.target.value)}
            className="text-[12px] bg-[rgba(255,255,255,0.05)] border border-[rgba(255,255,255,0.08)] rounded-xl px-3 py-2 text-[rgba(255,255,255,0.7)] outline-none"
          >
            <option value="">All actions</option>
            {ACTION_TYPES.map(a => (
              <option key={a} value={a}>{ACTION_LABELS[a]?.label ?? a}</option>
            ))}
          </select>
          {/* FIX-ROUND-3B — shows dd/mm/yyyy on any browser locale; value stays ISO */}
          <AuDateInput
            aria-label="Filter by date"
            value={filterDate}
            onChange={e => setFilterDate(e.target.value)}
            className="text-[12px] bg-[rgba(255,255,255,0.05)] border border-[rgba(255,255,255,0.08)] rounded-xl px-3 py-2 text-[rgba(255,255,255,0.7)] outline-none"
          />
          {(filterAction || filterDate) && (
            <button
              onClick={() => { setFilterAction(''); setFilterDate(''); }}
              className="text-[12px] text-[rgba(255,255,255,0.55)] hover:text-white transition-colors px-2"
            >
              Clear
            </button>
          )}
        </div>

        {/* Table */}
        {loading ? (
          <div className="flex justify-center py-12">
            <div className="w-6 h-6 rounded-full border-2 border-[#1D9E75] border-t-transparent animate-spin" />
          </div>
        ) : logs.length === 0 ? (
          <div className="text-center py-16 text-[rgba(255,255,255,0.5)] text-sm">
            No audit events found.
          </div>
        ) : (
          <div className="m-table-scroll m-table-cards bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)] rounded-2xl overflow-hidden">
            {/* FIX-MOBILE-2 — `m-table-scroll`: the records table scrolls inside its card on a phone (IP column was cut off). */}
            {/* FIX-ROUND-3B — `m-table-cards`: on a phone each record is a labelled card instead (data-label per cell). */}
            <table className="w-full">
              <thead>
                <tr className="border-b border-[rgba(255,255,255,0.05)]">
                  {['Timestamp', 'Action', 'Resource', 'Resource ID', 'IP Address'].map(h => (
                    <th key={h} className="text-left px-4 py-3 text-[10px] font-semibold text-[rgba(255,255,255,0.5)] uppercase tracking-wider">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {logs.map((log, i) => {
                  const meta = ACTION_LABELS[log.action] ?? { label: log.action, color: 'text-[rgba(255,255,255,0.55)] bg-[rgba(255,255,255,0.05)]' };
                  return (
                    <tr
                      key={log.id}
                      className={`border-b border-[rgba(255,255,255,0.03)] hover:bg-[rgba(255,255,255,0.02)] transition-colors ${
                        i === logs.length - 1 ? 'border-0' : ''
                      }`}
                    >
                      <td data-label="Timestamp" className="px-4 py-3 text-[11px] text-[rgba(255,255,255,0.55)] whitespace-nowrap">
                        {new Date(log.created_at).toLocaleString('en-AU', {
                          day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
                        })}
                      </td>
                      <td data-label="Action" className="px-4 py-3">
                        <span className={`whitespace-nowrap text-[10px] font-semibold px-2 py-0.5 rounded-full ${meta.color}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td data-label="Resource" className="px-4 py-3 text-[11px] text-[rgba(255,255,255,0.5)] capitalize">
                        {log.resource_type.replace('_', ' ')}
                      </td>
                      <td data-label="Resource ID" className="px-4 py-3 text-[10px] text-[rgba(255,255,255,0.5)] font-mono">
                        {log.resource_id ? log.resource_id.slice(0, 8) + '…' : '—'}
                      </td>
                      <td data-label="IP Address" className="px-4 py-3 text-[11px] text-[rgba(255,255,255,0.5)]">
                        {log.ip_address ?? '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}