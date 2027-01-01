'use client';

import Link from 'next/link';
import type { Health } from '@/lib/aria/health-score';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { saveFetch } from '@/lib/api/save-fetch';
import { useReader } from '@/lib/query/use-read';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronRight,
  ClipboardCheck,
  Database,
  Edit3,
  HelpCircle,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { useBusinessContext } from '@/components/providers/BusinessProvider';
import { markdownToPlainLines } from '@/lib/aria/markdown-lite';
import { SkeletonHandoff } from '@/components/motion/SkeletonHandoff';

type Priority = 'urgent' | 'high' | 'medium' | 'low';
type ActionStatus = 'pending' | 'approved' | 'ignored' | 'completed' | 'edited';

type DataStatus = {
  has_pos_connection: boolean;
  has_sales_data: boolean;
  has_product_data: boolean;
  has_inventory_data: boolean;
  has_supplier_data: boolean;
  has_customer_data: boolean;
  has_staff_data: boolean;
  has_uploaded_data: boolean;
  has_previous_actions: boolean;
  last_sync_at: string | null;
  missing_required_data: string[];
};

type BrainRecommendation = {
  id?: string;
  title: string;
  category: string;
  priority: Priority;
  recommendation: string;
  reason: string;
  expected_impact: string;
  risk_if_ignored: string;
  evidence: string[];
  confidence: 'low' | 'medium' | 'high';
  suggested_action?: {
    type: string;
    label: string;
    requires_owner_approval: boolean;
    payload: Record<string, unknown>;
  };
};

type BrainObservation = {
  title: string;
  category: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  what_happened: string;
  what_it_means: string;
  evidence: string[];
  confidence: 'low' | 'medium' | 'high';
};

type BrainOutput = {
  summary: string;
  business_health_score: number | null;
  business_health?: Health;
  data_status: DataStatus | null;
  observations: BrainObservation[];
  recommendations: BrainRecommendation[];
  questions_to_ask_owner: string[];
  missing_data: string[];
  onboarding_guidance?: string;
  error?: string;
  raw_counts?: Record<string, number>;
};

type LiveAlert = {
  type: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
};

type LiveResult = {
  data_status: {
    has_pos_data: boolean;
    has_inventory: boolean;
    has_staff: boolean;
    last_sale_at: string | null;
    freshness: 'live' | 'stale' | 'empty';
  };
  live_summary: {
    today_revenue_cents: number;
    today_transaction_count: number;
    today_vs_yesterday_pct: number | null;
    today_vs_last_week_pct: number | null;
    top_products_today: Array<{ name: string; qty: number; revenue_cents: number }>;
    low_stock_count: number;
    out_of_stock_count: number;
    active_staff_count: number;
  };
  alerts: LiveAlert[];
  recommendations: Array<{ action: string; reason: string; category: string; urgency: string }>;
  aria_commentary: string | null;
  generated_at: string;
};

const EMPTY_STATUS: DataStatus = {
  has_pos_connection: false,
  has_sales_data: false,
  has_product_data: false,
  has_inventory_data: false,
  has_supplier_data: false,
  has_customer_data: false,
  has_staff_data: false,
  has_uploaded_data: false,
  has_previous_actions: false,
  last_sync_at: null,
  missing_required_data: ['sales data', 'product catalogue', 'inventory or stock levels'],
};

const EMPTY_OUTPUT: BrainOutput = {
  summary: 'Aria is ready, but live business data is not connected yet.',
  business_health_score: null,
  data_status: EMPTY_STATUS,
  observations: [],
  recommendations: [],
  questions_to_ask_owner: [],
  missing_data: EMPTY_STATUS.missing_required_data,
};

const priorityClass: Record<Priority, string> = {
  urgent: 'bg-red-500/20 text-red-200 border-red-400/30',
  high: 'bg-red-500/15 text-red-300 border-red-400/20',
  medium: 'bg-amber-500/15 text-amber-300 border-amber-400/20',
  low: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/20',
};

const severityClass: Record<BrainObservation['severity'], string> = {
  critical: 'text-red-200',
  high: 'text-red-200',
  medium: 'text-amber-200',
  low: 'text-emerald-200',
};

function dateLabel(value: string | null) {
  if (!value) return 'No sync or import yet';
  return new Date(value).toLocaleString('en-AU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** The brain is asked by POST. `costly`: it can be a model's answer, so it is kept for five minutes and never asked again on its own. */
// `partial`: with no AI connected it answers 200 with an `error` beside the figures it could still work out.
const BRAIN = { partial: true, costly: true, quiet: true, timeoutMs: 90_000, what: 'your morning summary' } as const;

async function saveAction(
  businessId: string,
  action: BrainRecommendation,
  status: ActionStatus
) {
  const created = await saveFetch('/api/aria/actions', {
    alone: true, // the change that matters is the next one
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      business_id: businessId,
      title: action.title,
      category: action.category,
      priority: action.priority === 'urgent' ? 'high' : action.priority,
      recommendation: action.recommendation,
      reason: action.reason,
      expected_impact: action.expected_impact,
      confidence: action.confidence,
      source: 'business_brain:morning_command_centre',
      payload: {
        evidence: action.evidence,
        risk_if_ignored: action.risk_if_ignored,
        suggested_action: action.suggested_action,
      },
    }),
  });
  if (!created.ok) throw new Error(`Action create failed ${created.status}`);
  const json = await created.json();
  const id = json.action?.id;
  if (!id) return;

  const updated = await saveFetch(`/api/aria/actions/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  if (!updated.ok) throw new Error(`Action update failed ${updated.status}`);
}

export function MorningCommandCentre() {
  const { business } = useBusinessContext();
  const [data, setData] = useState<BrainOutput>(EMPTY_OUTPUT);
  const [loading, setLoading] = useState(true);
  const [live, setLive] = useState<LiveResult | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [why, setWhy] = useState<BrainOutput | null>(null);
  const [whyLoading, setWhyLoading] = useState(false);
  const [editing, setEditing] = useState<BrainRecommendation | null>(null);
  const [actionState, setActionState] = useState<Record<string, ActionStatus>>({});
  const [working, setWorking] = useState<string | null>(null);

  const read = useReader();
  const retried = useRef(false);
  const loadLive = useCallback(async (businessId: string) => {
    setLiveLoading(true);
    try {
      setLive(await read<LiveResult>('/api/aria/live-intelligence', { body: { business_id: businessId }, costly: true, quiet: true, fresh: true, timeoutMs: 90_000 }));
    } catch {
      // silent — live panel is optional
    } finally {
      setLiveLoading(false);
    }
  }, [read]);

  const load = useCallback(async (forceRefresh = false) => {
    if (!business?.id) {
      // Retry in 2s — business context may not be loaded yet
      setTimeout(() => load(), 2000);
      return;
    }

    setLoading(true);
    // Live intelligence is loaded on demand (refresh button), not on initial mount,
    // to prevent concurrent ops_narrative calls (each is a full AI invocation).
    try {
      const result = await read<BrainOutput>('/api/aria/business-brain', { body: { business_id: business.id, mode: 'daily', force_refresh: forceRefresh }, ...BRAIN, fresh: forceRefresh });
      retried.current = false;
      setData({ ...EMPTY_OUTPUT, ...result, data_status: result.data_status ?? EMPTY_STATUS });
    } catch (error) {
      console.error('[MCC] business brain failed:', error, 'business_id:', business?.id);
      setData({
        ...EMPTY_OUTPUT,
        summary: 'Aria could not load business data right now. Retrying…',
        error: String(error),
      });
      // Retry once after 3s. M23 — once: it used to ask for a paid fresh answer every 3 s for as long as it kept failing.
      if (!retried.current) { retried.current = true; setTimeout(() => load(true), 3000); }
    } finally {
      setLoading(false);
    }
  }, [business?.id, read]);

  useEffect(() => {
    load();
  }, [load]);

  const status = data.data_status ?? EMPTY_STATUS;
  const hasAnyData = status.has_sales_data || status.has_product_data || status.has_inventory_data || status.has_supplier_data || status.has_customer_data || status.has_uploaded_data;

  const topActions = useMemo(() => {
    const order: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
    return [...(data.recommendations ?? [])].sort((a, b) => order[a.priority] - order[b.priority]).slice(0, 6);
  }, [data.recommendations]);

  async function persist(action: BrainRecommendation, statusToSet: ActionStatus) {
    if (!business?.id) return;
    const key = action.title;
    setWorking(key);
    try {
      await saveAction(business.id, action, statusToSet);
      setActionState(prev => ({ ...prev, [key]: statusToSet }));
    } catch (error) {
      console.error('Morning Command Centre: action save failed', error);
    } finally {
      setWorking(null);
    }
  }

  async function askWhy(action: BrainRecommendation) {
    if (!business?.id) return;
    setWhyLoading(true);
    setWhy(null);
    try {
      const result = await read<BrainOutput>('/api/aria/business-brain', { body: { business_id: business.id, mode: 'explain', context: action, force_refresh: false }, ...BRAIN });
      setWhy(result);
    } catch (error) {
      console.error('Morning Command Centre: explanation failed', error);
      setWhy({
        ...EMPTY_OUTPUT,
        summary: 'Aria could not explain this recommendation right now.',
        missing_data: status.missing_required_data,
      });
    } finally {
      setWhyLoading(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-white/10 bg-[#12131a]/95 shadow-2xl shadow-black/20">
      <div className="border-b border-white/10 bg-[linear-gradient(135deg,rgba(29,158,117,0.18),rgba(255,255,255,0.02))] p-5 md:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#178260] text-xs font-bold text-white">A</span>
              <span className="text-[10px] font-semibold uppercase tracking-[.18em] text-[#5ee0b1]">AI Co-owner</span>
              <span className="h-1.5 w-1.5 rounded-full bg-[#1D9E75] animate-pulse" />
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-white">Today&apos;s business plan</h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-white/50">
              {loading ? 'Checking connected records...' : data.summary}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => load(true)}
              disabled={loading}
              title="Force refresh — bypasses 30-minute cache"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-white/70 hover:bg-white/10 disabled:opacity-40"
            >
              {loading ? '…' : '↺'} Refresh
            </button>
            <Link href="/dashboard/ask-aria" className="inline-flex items-center gap-2 rounded-xl bg-[#178260] px-3 py-2 text-xs font-semibold text-white hover:bg-[#188765]">
              Ask Aria
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>

      <div className="space-y-5 p-4 md:p-5">
        {/* Live Now panel — only shown when POS data exists */}
        {(liveLoading || live) && (
          <Panel>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-white">
                <span className="text-[#8ff1c9]"><Activity className="h-4 w-4" /></span>
                <h3 className="text-sm font-semibold">Live Now</h3>
                {live?.data_status?.freshness === 'live' && (
                  <span className="flex items-center gap-1 rounded-full bg-[#1D9E75]/20 px-2 py-0.5 text-[10px] font-semibold text-[#8ff1c9]">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1D9E75]" />LIVE
                  </span>
                )}
                {live?.data_status?.freshness === 'stale' && (
                  <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">STALE</span>
                )}
              </div>
              {live?.data_status?.last_sale_at && (
                <p className="text-[10px] text-white/50">Last sale: {new Date(live.data_status.last_sale_at).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' })}</p>
              )}
            </div>

            {/* MICRO-10 05 — the skeleton tiles and the real tiles share one cell, so the figures land where
                the placeholders were (crossfade, no jump). Same three states as before: loading, live, nothing. */}
            <SkeletonHandoff loading={!!(liveLoading && !live)} skeleton={
              <div className="grid gap-2 sm:grid-cols-3">
                {[1,2,3].map(i => <div key={i} className="h-16 animate-pulse rounded-xl bg-white/5" />)}
              </div>
            }>{live ? (
              <>
                {live.live_summary && (
                <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  <div className="rounded-xl border border-white/10 bg-black/20 p-3">
                    <p className="text-[10px] uppercase tracking-[.12em] text-white/55">Today&apos;s revenue</p>
                    <p className="mt-1 text-xl font-semibold text-white">A${((live.live_summary.today_revenue_cents ?? 0) / 100).toFixed(0)}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/20 p-3">
                    <p className="text-[10px] uppercase tracking-[.12em] text-white/55">Transactions</p>
                    <p className="mt-1 text-xl font-semibold text-white">{live.live_summary.today_transaction_count ?? 0}</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/20 p-3">
                    <p className="text-[10px] uppercase tracking-[.12em] text-white/55">vs Yesterday</p>
                    {live.live_summary.today_vs_yesterday_pct != null ? (
                      <p className={`mt-1 flex items-center gap-1 text-xl font-semibold ${live.live_summary.today_vs_yesterday_pct >= 0 ? 'text-[#8ff1c9]' : 'text-red-300'}`}>
                        {live.live_summary.today_vs_yesterday_pct >= 0 ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                        {live.live_summary.today_vs_yesterday_pct > 0 ? '+' : ''}{live.live_summary.today_vs_yesterday_pct}%
                      </p>
                    ) : <p className="mt-1 text-sm text-white/55">No prior data</p>}
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/20 p-3">
                    <p className="text-[10px] uppercase tracking-[.12em] text-white/55">vs Last week</p>
                    {live.live_summary.today_vs_last_week_pct != null ? (
                      <p className={`mt-1 flex items-center gap-1 text-xl font-semibold ${live.live_summary.today_vs_last_week_pct >= 0 ? 'text-[#8ff1c9]' : 'text-red-300'}`}>
                        {live.live_summary.today_vs_last_week_pct >= 0 ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                        {live.live_summary.today_vs_last_week_pct > 0 ? '+' : ''}{live.live_summary.today_vs_last_week_pct}%
                      </p>
                    ) : <p className="mt-1 text-sm text-white/55">No prior data</p>}
                  </div>
                </div>
                )}

                {(live.alerts ?? []).length > 0 && (
                  <div className="mt-3 space-y-2">
                    {live.alerts.slice(0, 4).map((alert, i) => (
                      <div key={i} className={`flex items-start gap-3 rounded-xl border p-3 ${
                        alert.severity === 'critical' ? 'border-red-400/20 bg-red-500/10' :
                        alert.severity === 'warning' ? 'border-amber-400/20 bg-amber-500/10' :
                        'border-white/10 bg-white/5'
                      }`}>
                        <AlertTriangle className={`mt-0.5 h-3.5 w-3.5 flex-shrink-0 ${
                          alert.severity === 'critical' ? 'text-red-400' :
                          alert.severity === 'warning' ? 'text-amber-400' : 'text-white/55'
                        }`} />
                        <div>
                          <p className="text-xs font-semibold text-white">{alert.title}</p>
                          <p className="text-[11px] text-white/50">{alert.detail}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {live.aria_commentary && (
                  <div className="mt-3 rounded-xl border border-[#1D9E75]/20 bg-[#1D9E75]/10 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-[.12em] text-[#8ff1c9]">✦ Aria on your business right now</p>
                    <p className="mt-1.5 text-sm leading-relaxed text-white/70">{markdownToPlainLines(String(live.aria_commentary ?? ''))}</p>
                  </div>
                )}

                {live.live_summary && (live.live_summary.top_products_today ?? []).length > 0 && (
                  <div className="mt-3">
                    <p className="mb-2 text-[10px] uppercase tracking-[.12em] text-white/50">Top sellers today</p>
                    <div className="flex flex-wrap gap-2">
                      {live.live_summary.top_products_today.slice(0, 5).map(p => (
                        <span key={p.name} className="rounded-full border border-white/10 bg-black/20 px-3 py-1 text-xs text-white/60">
                          {p.name} <span className="text-white/50">×{p.qty}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}</SkeletonHandoff>
          </Panel>
        )}

        <Panel>
          <SectionTitle icon={<Database className="h-4 w-4" />} title="Data Status" />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <StatusPill label="POS connected" connected={status.has_pos_connection} checking={loading} />
            <StatusPill label="Sales data" connected={status.has_sales_data} checking={loading} />
            <StatusPill label="Products" connected={status.has_product_data} checking={loading} />
            <StatusPill label="Inventory" connected={status.has_inventory_data} checking={loading} />
            <StatusPill label="Supplier costs" connected={status.has_supplier_data} checking={loading} />
            <StatusPill label="Customers" connected={status.has_customer_data} checking={loading} />
            <StatusPill label="Staff" connected={status.has_staff_data} checking={loading} />
            <StatusPill label="Uploaded data" connected={status.has_uploaded_data} checking={loading} />
            <div className="rounded-xl border border-white/10 bg-black/20 p-3 sm:col-span-2 lg:col-span-4">
              <p className="text-[10px] uppercase tracking-[.12em] text-white/55">Last sync/import</p>
              <p className="mt-1 text-xs font-medium text-white/65">{loading ? 'Checking...' : dateLabel(status.last_sync_at)}</p>
            </div>
          </div>
          {!loading && !hasAnyData && (
            <div className="mt-4 rounded-xl border border-amber-300/20 bg-amber-500/10 p-4">
              <p className="text-sm font-medium text-amber-100">Aria is ready, but live business data is not connected yet.</p>
              <p className="mt-1 text-xs leading-relaxed text-amber-100/70">
                Start using Aria POS or connect your existing POS to unlock live intelligence.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {business?.pos_enabled !== false && (
                  <Link href="/pos" className="inline-flex items-center gap-1.5 rounded-xl bg-[#178260] px-3 py-2 text-xs font-semibold text-white hover:bg-[#188765]">Open Aria POS</Link>
                )}
                <OnboardingLink href="/dashboard/integrations" label="Connect existing POS" />
                {business?.pos_enabled !== false && (
                  <OnboardingLink href="/pos/products" label="Add products" />
                )}
                <Link href="/dashboard/import-data" className="text-xs text-white/55 hover:text-white/60 underline px-1">Import historical data</Link>
              </div>
            </div>
          )}
        </Panel>

        <div className="grid gap-4 xl:grid-cols-[.8fr_1.2fr]">
          <Panel>
            <SectionTitle icon={<ShieldCheck className="h-4 w-4" />} title="Business Health Score" />
            <HealthPanel health={data.business_health ?? null} loading={loading} />
          </Panel>

          <Panel>
            <SectionTitle icon={<Sparkles className="h-4 w-4" />} title="What Aria Found" />
            {data.observations.length ? (
              <div className="grid gap-3 md:grid-cols-2">
                {data.observations.slice(0, 4).map(observation => (
                  <div key={`${observation.category}-${observation.title}`} className="rounded-xl border border-white/10 bg-black/20 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-semibold text-white">{observation.title}</p>
                      <span className={`text-[10px] font-semibold uppercase ${severityClass[observation.severity]}`}>{observation.severity}</span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-white/50">{observation.what_happened}</p>
                    <p className="mt-2 text-xs leading-relaxed text-white/55">{observation.what_it_means}</p>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyMessage text={loading ? CHECKING : status.missing_required_data.length ? `Start using Aria POS to generate live intelligence. Missing: ${status.missing_required_data.join(', ')}.` : 'No urgent changes found in connected records.'} />
            )}
          </Panel>
        </div>

        <Panel>
          <SectionTitle icon={<ClipboardCheck className="h-4 w-4" />} title="Today's AI Decisions" />
          {topActions.length ? (
            <div className="space-y-3">
              {topActions.map(action => {
                const statusText = actionState[action.title] ?? 'pending';
                return (
                  <div key={action.title} className="rounded-xl border border-white/10 bg-white/[0.035] p-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${priorityClass[action.priority]}`}>{action.priority}</span>
                          <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-medium capitalize text-white/55">{action.category}</span>
                          {statusText !== 'pending' && <span className="rounded-full border border-[#1D9E75]/30 bg-[#1D9E75]/10 px-2 py-0.5 text-[10px] text-[#8ff1c9]">{statusText}</span>}
                        </div>
                        <h3 className="text-sm font-semibold text-white">{action.recommendation}</h3>
                        <p className="mt-1 text-xs leading-relaxed text-white/50">{action.reason}</p>
                        <div className="mt-3 grid gap-2 md:grid-cols-3">
                          <InfoTile label="Expected impact" value={action.expected_impact} />
                          <InfoTile label="Risk if ignored" value={action.risk_if_ignored} />
                          <InfoTile label="Confidence" value={action.confidence} />
                        </div>
                        {action.evidence.length > 0 && (
                          <div className="mt-3 rounded-lg bg-black/20 px-3 py-2">
                            <p className="text-[10px] uppercase tracking-[.12em] text-white/50">Evidence used</p>
                            <ul className="mt-1 space-y-1 text-[11px] text-white/50">
                              {action.evidence.slice(0, 4).map(item => <li key={item}>{item}</li>)}
                            </ul>
                          </div>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2 lg:justify-end">
                        <ActionButton disabled={working === action.title} onClick={() => persist(action, 'approved')}><Check className="h-3.5 w-3.5" />Approve</ActionButton>
                        <ActionButton onClick={() => setEditing(action)}><Edit3 className="h-3.5 w-3.5" />Edit</ActionButton>
                        <ActionButton disabled={working === action.title} onClick={() => persist(action, 'ignored')}><X className="h-3.5 w-3.5" />Ignore</ActionButton>
                        <ActionButton onClick={() => askWhy(action)}><HelpCircle className="h-3.5 w-3.5" />Ask Why</ActionButton>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyMessage text={loading ? CHECKING : "No recommendations yet. Start using Aria POS to generate live intelligence."} />
          )}
        </Panel>

        <Panel>
          <SectionTitle icon={<HelpCircle className="h-4 w-4" />} title="Ask Aria Why" />
          <div className="rounded-xl border border-[#1D9E75]/20 bg-[#1D9E75]/10 p-4">
            <p className="text-sm font-medium text-white">I checked your connected business records. Ask why I recommended an action.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {['Why should I order this?', 'Where am I losing margin?', 'What should I discount?', 'What should I not reorder?', 'What changed since last week?'].map(prompt => (
                <Link key={prompt} href={`/dashboard/ask-aria?q=${encodeURIComponent(prompt)}`} className="rounded-full border border-white/10 bg-black/20 px-3 py-1.5 text-xs text-white/65 hover:bg-white/10 hover:text-white">
                  {prompt}
                </Link>
              ))}
            </div>
          </div>
          {(whyLoading || why) && (
            <div className="mt-3 rounded-xl border border-white/10 bg-black/30 p-4">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-xs font-semibold uppercase tracking-[.14em] text-[#8ff1c9]">Aria explains</p>
                <button onClick={() => setWhy(null)} className="text-white/55 hover:text-white"><X className="h-4 w-4" /></button>
              </div>
              {whyLoading ? (
                <p className="text-sm text-white/55">Checking the evidence...</p>
              ) : (
                <>
                  <p className="text-sm leading-relaxed text-white/65">{markdownToPlainLines(String(why?.summary ?? ''))}</p>
                  {why?.missing_data?.length ? <p className="mt-2 text-xs text-white/55">Missing data: {why.missing_data.join(', ')}</p> : null}
                </>
              )}
            </div>
          )}
        </Panel>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#151720] p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-white">Edit recommendation</p>
                <p className="mt-1 text-xs text-white/55">This saves your edited version as an owner-reviewed action.</p>
              </div>
              <button onClick={() => setEditing(null)} className="text-white/55 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <textarea
              value={editing.recommendation}
              onChange={event => setEditing({ ...editing, recommendation: event.target.value })}
              className="min-h-28 w-full rounded-xl border border-white/10 bg-black/30 p-3 text-sm text-white outline-none focus:border-[#1D9E75]/60"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setEditing(null)} className="rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-white/60 hover:bg-white/10">Cancel</button>
              <button
                onClick={() => {
                  persist(editing, 'edited');
                  setEditing(null);
                }}
                className="rounded-xl bg-[#178260] px-4 py-2 text-xs font-semibold text-white hover:bg-[#188765]"
              >
                Save edit
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function SectionTitle({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="mb-3 flex items-center gap-2 text-white">
      <span className="text-[#8ff1c9]">{icon}</span>
      <h3 className="text-sm font-semibold">{title}</h3>
    </div>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-4">{children}</div>;
}

const CHECKING = 'Checking your records…'

// M77 — the score is never shown without what it is made of, and a shop with too little to measure gets words, not a number.
function HealthPanel({ health, loading }: { health: Health | null; loading: boolean }) {
  if (!health) return <EmptyMessage text={loading ? CHECKING : 'The health score could not be read just now.'} />;
  return (
    <div>
      {health.score !== null
        ? <p className="text-5xl font-semibold text-white">{health.score}<span className="ml-2 text-sm font-normal text-white/55">out of 100</span></p>
        : <p className="text-sm text-white">{health.insufficient_data ? 'Not enough data yet' : health.line}</p>}
      <ul className="mt-3 space-y-2">
        {health.parts.map(p => (
          <li key={p.key} className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-white/70"><span className="text-white">{p.label}.</span> {p.text}</span>
            <span className="shrink-0 tabular-nums text-white/70">{p.state === 'off' ? `−${p.points_off}` : p.state === 'ok' ? '0' : 'not counted'}</span>
          </li>
        ))}
      </ul>
      {health.score !== null && <p className="mt-3 text-xs text-white/55">Starts at 100. The numbers on the right are taken off.</p>}
    </div>
  );
}

// PHONE-PASS — while the check is still running it said "Not connected" for everything, which reads as a fault.
function StatusPill({ label, connected, checking }: { label: string; connected: boolean; checking?: boolean }) {
  return (
    <div className="rounded-xl border border-white/10 bg-black/20 p-3">
      <p className="text-[10px] uppercase tracking-[.12em] text-white/55">{label}</p>
      <p className={`mt-1 text-xs font-semibold ${connected ? 'text-[#8ff1c9]' : 'text-white/55'}`}>
        {connected ? 'Connected' : checking ? 'Checking…' : 'Not connected'}
      </p>
    </div>
  );
}

function EmptyMessage({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-black/20 p-4">
      <div className="flex gap-3">
        <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-300" />
        <p className="text-sm leading-relaxed text-white/55">{text}</p>
      </div>
    </div>
  );
}

function InfoTile({ label, value }: { label: string; value: string }) {
  return (
    <p className="rounded-lg bg-black/20 px-3 py-2 text-[11px] leading-relaxed text-white/55">
      <span className="block text-white/50">{label}</span>
      {value || 'Not available'}
    </p>
  );
}

function ActionButton({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-white/65 hover:bg-white/10 hover:text-white disabled:cursor-wait disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function OnboardingLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="rounded-lg border border-white/10 bg-black/20 px-3 py-1.5 text-xs font-medium text-white/70 hover:bg-white/10 hover:text-white">
      {label}
    </Link>
  );
}
