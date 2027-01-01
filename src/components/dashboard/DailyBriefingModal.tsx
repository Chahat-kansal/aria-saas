'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { moreSprings } from '@/lib/motion';
import { saveFetch } from '@/lib/api/save-fetch';
import { useReader } from '@/lib/query/use-read';
import { useBusinessContext } from '@/components/providers/BusinessProvider';
import { hourOfDayAEST, resolveTimezone } from '@/lib/date-au';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { stripMarkdownToPlainText } from '@/lib/aria/markdown-lite';
import {
  briefingStaysSmall, prepareBriefingRecs, decideBriefingMount, briefingStorageKeys, parseBriefingCache,
  serializeBriefingCache, BRIEFING_CLIENT_TIMEOUT_MS,
} from '@/lib/aria/briefing-display';

// MOBILE-CHECK-2 F1 — localStorage can throw (Safari private mode, quota, disabled storage).
// None of the new day-cache keys may ever break the dashboard, so every access goes through these.
function lsGet(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function lsSet(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable — cache is best-effort */ }
}
function lsRemove(key: string): void {
  try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
}

interface Recommendation {
  id: string;
  priority: 'high' | 'medium' | 'low';
  category: 'customers' | 'revenue' | 'stock' | 'reviews' | 'marketing' | 'compliance';
  title: string;
  description: string;
  action_label: string;
  action_type: 'winback' | 'review_reply' | 'promotion' | 'reorder' | 'campaign' | 'navigate' | 'dismiss';
  action_payload: Record<string, string>;
  metric?: string;
  metric_label?: string;
  trend?: 'up' | 'down' | 'flat' | null;
}

const PRIORITY_BAR: Record<string, string> = {
  high: 'bg-red-500', medium: 'bg-amber-400', low: 'bg-emerald-500',
};
const PRIORITY_BADGE: Record<string, string> = {
  high: 'bg-red-500/10 text-red-400 border border-red-500/20',
  medium: 'bg-amber-400/10 text-amber-400 border border-amber-400/20',
  low: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
};
const ACTION_BTN: Record<string, string> = {
  winback: 'bg-emerald-600 hover:bg-emerald-500 text-white',
  campaign: 'bg-emerald-600 hover:bg-emerald-500 text-white',
  review_reply: 'bg-amber-500 hover:bg-amber-400 text-white',
  reorder: 'bg-blue-600 hover:bg-blue-500 text-white',
  promotion: 'bg-violet-600 hover:bg-violet-500 text-white',
  navigate: 'border border-[rgba(255,255,255,0.15)] text-[rgba(255,255,255,0.7)] hover:text-white',
  dismiss: 'border border-[rgba(255,255,255,0.1)] text-[rgba(255,255,255,0.55)]',
};
const CATEGORY_ICON: Record<string, string> = {
  customers: '👥', revenue: '💰', stock: '📦',
  reviews: '⭐', marketing: '📣', compliance: '✅',
};
const ACTION_ROUTES: Record<string, string> = {
  winback: '/dashboard/winback', review_reply: '/dashboard/reviews',
  promotion: '/dashboard/churn', reorder: '/pos/products?filter=low_stock',
  campaign: '/dashboard/winback',
};

// FIX-ROUND-3A P6 (audit N14) — was the BROWSER's hour: "Good morning" at 12:06 pm AEDT on a UTC
// device. Now the venue's hour (date-au; Melbourne default when the business has no timezone).
function greeting(tz?: string | null): string {
  const hour = hourOfDayAEST(new Date().toISOString(), tz ?? null);
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

/** Where a pill sits on a wide screen: left of both floating buttons, in either dashboard look, and above the strip along the bottom of the roster. */
const PILL_WIDE = 'aria-brief-pill md:left-auto md:right-[140px] md:bottom-14 md:w-[280px]';

function SkeletonCard() {
  return (
    <div className="bg-[rgba(255,255,255,0.03)] border border-[rgba(255,255,255,0.07)] rounded-xl p-3.5 animate-pulse">
      <div className="flex gap-3">
        <div className="w-6 h-6 rounded bg-[rgba(255,255,255,0.06)] flex-shrink-0" />
        <div className="flex-1 space-y-2">
          <div className="h-3 bg-[rgba(255,255,255,0.06)] rounded w-3/4" />
          <div className="h-2.5 bg-[rgba(255,255,255,0.04)] rounded w-full" />
          <div className="h-2.5 bg-[rgba(255,255,255,0.04)] rounded w-2/3" />
        </div>
      </div>
    </div>
  );
}

// Exported so other components can trigger the briefing manually.
// Clears any local dismiss flag for today, then dispatches an event
// the modal listens for. The modal re-runs load() on the event.
export function showAriaBriefing() {
  if (typeof window === 'undefined') return;
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  localStorage.removeItem(`aria_briefing_dismissed_${today}`);
  window.dispatchEvent(new CustomEvent('aria:show-briefing'));
}

export function DailyBriefingModal() {
  const { business } = useBusinessContext();
  const router = useRouter();
  const pathname = usePathname();

  // Visibility is ALWAYS controlled by user action — never by data state
  const [isBriefingOpen, setIsBriefingOpen] = useState(false);
  const [hasUserDismissedBriefing, setHasUserDismissedBriefing] = useState(false);
  const [isBriefingLoading, setIsBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState(false);
  const [authFailed, setAuthFailed] = useState(false);  // stop all retries after 401
  const [recs, setRecs] = useState<Recommendation[]>([]);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [hasLiveData, setHasLiveData] = useState(false);
  // MOBILE-CHECK-2 F1 — the loading state is now a small dismissible pill (mobile) / closable
  // corner card (desktop); a slow load times out client-side instead of holding the screen.
  const [loadingHidden, setLoadingHidden] = useState(false);
  // TEAM-7 — true once the owner has asked for the brief (the Briefing button, or the small pill): from then on it is the card, on every page.
  const [asked, setAsked] = useState(false);
  const small = briefingStaysSmall(pathname, asked);
  const [timedOut, setTimedOut] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  // LOCAL date (YYYY-MM-DD) — UTC caused dismissals to persist across
  // the user's local day in AU timezones until UTC midnight rolled over.
  const today = (() => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  })();

  // `force` = the owner asked (header "Briefing" button / showAriaBriefing): always a fresh load.
  // Without it (mount / navigation) the sheet auto-opens at most once per local day per business
  // and reuses that day's cached recs — MOBILE-CHECK-2 F1 (b): it used to re-fetch, and possibly
  // re-run the AI fallback, on every dashboard navigation.
  const read = useReader();
  const load = useCallback(async (opts?: { force?: boolean }) => {
    if (!business?.id) return;
    // CANOPY-OS-1 — inside a Canopy window this would pop up again in every window that is opened.
    if (window.self !== window.top) return;
    if (authFailed) return;  // session expired — don't hammer API
    const force = opts?.force === true;
    const keys = briefingStorageKeys(business.id, today);

    // Respect localStorage dismiss for today only — never auto-dismiss for other reasons
    const lsKey = keys.dismissed;
    if (lsGet(lsKey)) {
      setHasUserDismissedBriefing(true);
      return;
    }

    if (!force) {
      const cached = parseBriefingCache<Recommendation>(lsGet(keys.cache));
      const remindRaw = lsGet(keys.remindAt);
      const remindAtMs = remindRaw ? Number(remindRaw) : null;
      const decision = decideBriefingMount({
        dismissedToday: false,
        autoOpenedToday: lsGet(keys.autoOpened) === '1',
        hasCache: cached !== null,
        remindAtMs: remindAtMs !== null && Number.isFinite(remindAtMs) ? remindAtMs : null,
        nowMs: Date.now(),
      });
      if (decision === 'skip') return;
      if (decision === 'show-cache' && cached) {
        lsRemove(keys.remindAt);
        lsSet(keys.autoOpened, '1');
        setAsked(false);
        setRecs(cached.recs);
        setHasLiveData(cached.hasLiveData);
        setIsBriefingOpen(true);
        return;
      }
    }

    // One load at a time; a forced load supersedes an in-flight automatic one.
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let didTimeOut = false;
    const timer = setTimeout(() => { didTimeOut = true; ctrl.abort(); }, BRIEFING_CLIENT_TIMEOUT_MS);
    // Whatever happens next, this counts as today's automatic attempt — later navigations must
    // not re-fetch (or re-run the AI fallback) because a previous attempt was slow or closed.
    lsSet(keys.autoOpened, '1');

    // Every successful path ends here: tidy the recs for display, cache them for the day, open.
    const finish = (raw: Recommendation[], live: boolean) => {
      const prepared = prepareBriefingRecs(raw);
      lsSet(keys.cache, serializeBriefingCache({ recs: prepared, hasLiveData: live }));
      setRecs(prepared);
      setHasLiveData(live);
      setTimeout(() => setIsBriefingOpen(true), 800);
      setIsBriefingLoading(false);
    };

    setAsked(force);
    setLoadingHidden(false);
    setTimedOut(false);
    setIsBriefingLoading(true);
    setBriefingError(false);

    // Stops waiting when the owner closes it or time runs out. The answer still arrives and is kept for the card.
    const closed = new Promise<never>((_, no) => ctrl.signal.addEventListener('abort', () => no(new Error('closed'))));
    closed.catch(() => { /* handled where it is awaited */ });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ask = (url: string, body?: object): Promise<{ status: number; data: any }> => Promise.race([
      read(url, { body, costly: true, quiet: true, fresh: force, timeoutMs: BRIEFING_CLIENT_TIMEOUT_MS }).then(data => ({ status: 200, data }), e => {
        const status = (e as { status?: number }).status ?? 0;
        if (!status) throw e;
        return { status, data: null };
      }),
      closed,
    ]);

    try {
      // Primary: council briefing — the 4-brain AI system
      // M23 — the same address the dashboard's own card reads, so opening the dashboard is one briefing, not two.
      const councilRes = await ask('/api/aria/briefing?businessId=' + business.id);

      if (councilRes.status === 401 || councilRes.status === 429) {
        setAuthFailed(true);
        setIsBriefingLoading(false);
        return;
      }

      if (councilRes.data) {
        const councilData = councilRes.data;
        if (councilData?.briefing || councilData?.recommendations?.length) {
          // If council returned structured recommendations, use them directly
          if (Array.isArray(councilData.recommendations) && councilData.recommendations.length > 0) {
            finish(councilData.recommendations.filter((r: Recommendation) => r.title?.trim() && r.description?.trim()), true);
            return;
          }
          // Council returned a text briefing — parse into multiple insight cards
          if (councilData?.briefing) {
            // BRIEF-FIX-1 (BUG 2) — this path builds cards directly from raw briefing text and
            // renders title/description with zero markdown handling, bypassing buildBriefingRecs()'s
            // server-side sanitizing entirely. Same plain-text contract applied here too.
            const text: string = stripMarkdownToPlainText(councilData.briefing);
            const sentences = text.split('. ').map((s: string) => s.trim()).filter((s: string) => s.length > 20);
            const mid = Math.ceil(sentences.length / 2);
            const cardTexts: string[] = sentences.length <= 2
              ? [sentences.join('. ')]
              : [sentences.slice(0, mid).join('. '), sentences.slice(mid).join('. ')];

            const cats: Array<{ category: Recommendation['category']; priority: Recommendation['priority'] }> = [
              { category: 'revenue', priority: 'high' },
              { category: 'customers', priority: 'high' },
              { category: 'stock', priority: 'medium' },
              { category: 'marketing', priority: 'medium' },
            ];

            const parsed: Recommendation[] = cardTexts.slice(0, 4).map((cardText, idx) => {
              const meta = cats[idx % cats.length];
              const words = cardText.split(' ');
              const cardTitle = words.slice(0, 6).join(' ').replace(/[,.:;]$/, '') + (words.length > 6 ? '...' : '');
              const cardId = 'council-' + String(idx);
              return {
                id: cardId,
                priority: meta.priority,
                category: meta.category,
                title: cardTitle,
                description: cardText,
                action_label: idx === 0 ? 'View full briefing' : 'Take action',
                action_type: 'navigate' as const,
                metric: '',
                metric_label: '',
                trend: null,
                action_payload: { href: '/dashboard/ask-aria?q=Give+me+the+full+detailed+daily+briefing+for+today+including+all+insights+recommendations+and+actions' },
              };
            });

            if (parsed.length > 1) {
              parsed.push({
                id: 'council-view-full',
                priority: 'low',
                category: 'compliance',
                title: 'Read full intelligence brief',
                description: 'Open Ask Aria to see the complete analysis with all insights and recommendations for today.',
                action_label: 'Open full briefing',
                action_type: 'navigate',
                metric: '',
                metric_label: '',
                trend: null,
                action_payload: { href: '/dashboard/ask-aria?q=Give+me+the+full+detailed+daily+briefing+for+today+including+all+insights+recommendations+and+actions' },
              });
            }

            finish(parsed.filter((r: Recommendation) => r.title.trim() && r.description.trim()), true);
            return;
          }
        }
      }

      // Fallback: legacy daily-briefing route
      const res = await ask('/api/aria/daily-briefing', { business_id: business.id, force_refresh: true });

      if (res.status === 401 || res.status === 429) {
        setAuthFailed(true);
        setIsBriefingLoading(false);
        return;
      }

      if (!res.data) {
        // Legacy route failed — show empty state instead of error
        finish([], false);
        return;
      }

      const data = res.data;

      if (data.dismissed_at) {
        const dd = new Date(data.dismissed_at);
        const yyyy = dd.getFullYear();
        const mm = String(dd.getMonth() + 1).padStart(2, '0');
        const day = String(dd.getDate()).padStart(2, '0');
        const dismissedDate = `${yyyy}-${mm}-${day}`;
        if (dismissedDate === today) {
          setHasUserDismissedBriefing(true);
          setIsBriefingLoading(false);
          return;
        }
      }

      if (data.remind_at && new Date(data.remind_at) > new Date()) {
        setIsBriefingLoading(false);
        return;
      }

      const validRecs = (data.recommendations ?? []).filter(
        (r: Recommendation) => r.title?.trim() && r.description?.trim()
      );

      finish(validRecs, validRecs.length > 0);
      return;
    } catch {
      if (ctrl.signal.aborted) {
        // Timed out (show the "ready via the Briefing button" pill, never the sheet) or the owner
        // closed the loading pill / a newer load superseded this one (show nothing).
        if (abortRef.current === ctrl) setIsBriefingLoading(false);
        if (didTimeOut) setTimedOut(true);
        return;
      }
      // Never show error — open with empty state instead
      setRecs([]);
      setHasLiveData(false);
      setTimeout(() => setIsBriefingOpen(true), 800);
    } finally {
      // Every exit — success, 401/429, dismissed/remind-at early returns, error — stops the timer.
      clearTimeout(timer);
    }

    setIsBriefingLoading(false);
  }, [business?.id, today, authFailed, read]);

  useEffect(() => { load(); }, [load]);

  // Abort an in-flight load if the layout unmounts (sign-out, leaving the dashboard).
  useEffect(() => () => { abortRef.current?.abort(); }, []);

  // The timed-out pill is informational — let it go on its own after a while.
  useEffect(() => {
    if (!timedOut) return;
    const t = setTimeout(() => setTimedOut(false), 12_000);
    return () => clearTimeout(t);
  }, [timedOut]);

  // Owner closed the loading pill / card: stop waiting, show nothing.
  function cancelLoading() {
    abortRef.current?.abort();
    setLoadingHidden(true);
    setIsBriefingLoading(false);
  }

  // Listen for manual trigger from header button
  useEffect(() => {
    const handler = () => {
      setHasUserDismissedBriefing(false);
      setIsBriefingOpen(false);
      // Brief delay so React commits the closed state before reopening
      setTimeout(() => { load({ force: true }); }, 100);
    };
    window.addEventListener('aria:show-briefing', handler);
    return () => window.removeEventListener('aria:show-briefing', handler);
  }, [load]);

  // Dismiss: user explicitly closes — set localStorage + PATCH DB
  async function dismiss() {
    setIsBriefingOpen(false);
    setHasUserDismissedBriefing(true);
    localStorage.setItem(`aria_briefing_dismissed_${today}`, '1');
    if (!business?.id) return;
    await saveFetch('/api/aria/daily-briefing', {
      alone: true,
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ business_id: business.id }),
    });
  }

  async function remindLater() {
    setIsBriefingOpen(false);
    if (!business?.id) return;
    // MOBILE-CHECK-2 F1 — the sheet no longer re-fetches on every navigation, so the reminder is
    // also kept locally: the first navigation after this time reopens today's cached brief.
    lsSet(briefingStorageKeys(business.id, today).remindAt, String(Date.now() + 2 * 60 * 60 * 1000));
    await saveFetch('/api/aria/daily-briefing', {
      alone: true,
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ business_id: business.id, remind_in_hours: 2 }),
    });
  }

  async function handleAction(rec: Recommendation) {
    setActionLoading(rec.id);
    if (rec.action_type === 'dismiss') {
      setRecs(prev => prev.filter(r => r.id !== rec.id));
      setActionLoading(null);
      return;
    }
    const route = rec.action_type === 'navigate' && rec.action_payload?.href
      ? rec.action_payload.href
      : ACTION_ROUTES[rec.action_type];
    if (route) { router.push(route); setIsBriefingOpen(false); }
    setActionLoading(null);
  }

  const sorted = [...recs].sort((a, b) => {
    const o = { high: 0, medium: 1, low: 2 };
    return o[a.priority] - o[b.priority];
  });

  // FIX-ROUND-3A P6 (audit N14) — no name → no name (was "Good morning, there"); the date is the venue's.
  const firstName = business?.owner_name?.trim().split(' ')[0] || null;
  const venueTz = (business as { timezone?: string | null } | null)?.timezone ?? null;
  const dateStr = new Date().toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: resolveTimezone(null, venueTz) });

  // Don't render if dismissed today
  if (hasUserDismissedBriefing) return null;

  return (
    <AnimatePresence>
      {/* MOBILE-CHECK-2 F1 — mobile loading state: a small dismissible pill, bottom-left, clear of
          the floating Aria button (bottom-right). It used to be a half-screen skeleton sheet with no
          way to close it, for up to a minute. Appears after 1s to avoid a flash on fast loads. */}
      {isBriefingLoading && !loadingHidden && (
        <motion.div
          key="loading-pill"
          role="status"
          className={(small ? PILL_WIDE : 'md:hidden') + ` fixed z-50 left-4 right-[88px] bottom-[calc(24px+env(safe-area-inset-bottom))]
            flex items-center gap-2 pl-3 pr-1 py-1.5 rounded-full bg-[#13131a] border border-[rgba(255,255,255,0.1)] shadow-2xl`}
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 20, opacity: 0 }}
          transition={{ ...moreSprings.sheet, delay: 1 }}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#1D9E75] animate-pulse flex-shrink-0" />
          <span className="flex-1 min-w-0 truncate text-[12px] text-[rgba(255,255,255,0.75)]">Preparing your brief…</span>
          <button
            onClick={cancelLoading}
            className="w-8 h-8 flex items-center justify-center rounded-full text-[rgba(255,255,255,0.55)] hover:text-white flex-shrink-0"
            aria-label="Hide briefing"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </motion.div>
      )}

      {/* Desktop loading skeleton — corner card, now with a close. Appears after 1s delay to avoid flash on fast connections */}
      {isBriefingLoading && !loadingHidden && !small && (
        <motion.div
          key="skeleton"
          className="hidden md:block fixed z-50 bg-[#13131a] border border-[rgba(255,255,255,0.08)] shadow-2xl
            md:bottom-6 md:right-6 md:left-auto md:w-[420px] md:rounded-2xl"
          initial={{ y: 60, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 60, opacity: 0 }}
          transition={{ ...moreSprings.sheet, delay: 1 }}
        >
          <div className="px-5 pt-5 pb-4 border-b border-[rgba(255,255,255,0.06)] flex items-start justify-between gap-3">
            <div>
              <div className="h-3 bg-[rgba(255,255,255,0.06)] rounded w-32 mb-2 animate-pulse" />
              <div className="h-4 bg-[rgba(255,255,255,0.08)] rounded w-48 animate-pulse" />
            </div>
            <button
              onClick={cancelLoading}
              className="w-7 h-7 flex items-center justify-center rounded-lg text-[rgba(255,255,255,0.5)] hover:text-white hover:bg-[rgba(255,255,255,0.06)] transition-colors flex-shrink-0"
              aria-label="Hide briefing"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5">
                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
          <div className="px-4 py-3 space-y-2.5">
            <SkeletonCard /><SkeletonCard /><SkeletonCard />
          </div>
        </motion.div>
      )}

      {/* Client timeout — never a sheet; a pill that says where the brief will be. */}
      {timedOut && !isBriefingLoading && !isBriefingOpen && (
        <motion.div
          key="timeout-pill"
          role="status"
          className="fixed z-50 left-4 right-[88px] bottom-[calc(24px+env(safe-area-inset-bottom))]
            md:left-auto md:right-6 md:bottom-6 md:w-[420px]
            flex items-center gap-2 pl-3 pr-1 py-1.5 rounded-2xl bg-[#13131a] border border-[rgba(255,255,255,0.1)] shadow-2xl"
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 20, opacity: 0 }}
          transition={moreSprings.sheet}
        >
          <span className="flex-1 min-w-0 text-[12px] leading-snug text-[rgba(255,255,255,0.75)]">
            Your brief is taking longer than usual — it&apos;ll be ready from the Briefing button.
          </span>
          <button
            onClick={() => setTimedOut(false)}
            className="w-8 h-8 flex items-center justify-center rounded-full text-[rgba(255,255,255,0.55)] hover:text-white flex-shrink-0"
            aria-label="Close"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </motion.div>
      )}

      {/* TEAM-7 — on the Team pages a brief nobody asked for waits here, clear of the floating buttons and of the strip under the roster.
          Pressed, it is the card. Leave the Team pages without pressing and it opens by itself, as it always has. */}
      {isBriefingOpen && !isBriefingLoading && small && (
        <motion.div
          key="ready-pill"
          role="status"
          className={PILL_WIDE + ` fixed z-50 left-4 right-[88px] bottom-[calc(24px+env(safe-area-inset-bottom))]
            flex items-center gap-1 pl-1 pr-1 py-1 rounded-full bg-[#13131a] border border-[rgba(255,255,255,0.1)] shadow-2xl`}
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 20, opacity: 0 }}
          transition={moreSprings.sheet}
        >
          <button
            onClick={() => setAsked(true)}
            className="flex-1 min-w-0 min-h-[44px] md:min-h-[36px] pl-2 pr-1 flex items-center gap-2 text-left rounded-full"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#1D9E75] flex-shrink-0" />
            <span className="flex-1 min-w-0 truncate text-[13px] text-white">Your brief is ready. Open it</span>
          </button>
          <button
            onClick={() => setIsBriefingOpen(false)}
            className="w-11 h-11 md:w-8 md:h-8 flex items-center justify-center rounded-full text-[rgba(255,255,255,0.55)] hover:text-white flex-shrink-0"
            aria-label="Hide briefing"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </motion.div>
      )}

      {isBriefingOpen && !isBriefingLoading && !small && (
        <motion.div
          key="modal"
          // MOBILE-CHECK-2 F1 (7) — z-[1300] on phones puts the sheet (and its backdrop) above the
          // 🧠 AriaBrainPanel trigger (z 1200, bottom:180) that sat over the card list; the Aria
          // button (z 9999) stays on top and the footer padding below keeps it off the buttons.
          className="fixed z-[1300] md:z-50 bg-[#13131a] border border-[rgba(255,255,255,0.08)] shadow-2xl overflow-hidden
            bottom-0 left-0 right-0 rounded-t-2xl
            md:bottom-6 md:right-6 md:left-auto md:w-[420px] md:rounded-2xl md:max-h-[85vh]"
          initial={{ y: 60, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 60, opacity: 0 }}
          transition={moreSprings.sheet}
        >
          {/* Mobile backdrop */}
          <motion.div
            className="fixed inset-0 bg-black/40 z-[-1] md:hidden"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={dismiss}
          />

          {/* Header */}
          <div className="px-5 pt-5 pb-4 border-b border-[rgba(255,255,255,0.06)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <div className="w-5 h-5 rounded-full bg-[#1D9E75] flex items-center justify-center">
                    <span className="text-[9px] font-bold text-white">A</span>
                  </div>
                  <span className="text-[10px] font-semibold text-[#1D9E75] uppercase tracking-wider">Aria Daily Brief</span>
                  <span className="w-1.5 h-1.5 rounded-full bg-[#1D9E75] animate-pulse" />
                </div>
                <h2 className="text-[15px] font-semibold text-white">
                  {greeting(venueTz)}{firstName ? `, ${firstName}` : ''}
                </h2>
                <p className="text-[11px] text-[rgba(255,255,255,0.55)] mt-0.5">{dateStr}</p>
              </div>
              <button
                onClick={dismiss}
                className="w-7 h-7 flex items-center justify-center rounded-lg text-[rgba(255,255,255,0.5)] hover:text-white hover:bg-[rgba(255,255,255,0.06)] transition-colors flex-shrink-0"
                aria-label="Close briefing"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-3.5 h-3.5">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>
          </div>

          {/* Error state — API failed but modal still shows */}
          {briefingError && (
            <div className="px-5 py-8 text-center">
              <p className="text-2xl mb-3">⚠️</p>
              <p className="text-sm font-semibold text-white mb-1">Couldn&apos;t load today&apos;s insights</p>
              <p className="text-xs text-[rgba(255,255,255,0.55)] mb-4">Aria couldn&apos;t connect to your business data right now.</p>
              <button
                onClick={() => { setBriefingError(false); setIsBriefingLoading(true); load({ force: true }); }}
                className="text-xs font-medium text-[#1D9E75] hover:underline"
              >
                Retry
              </button>
              <button onClick={dismiss} className="block mx-auto mt-3 text-xs text-[rgba(255,255,255,0.5)] hover:text-white transition-colors">
                Dismiss for today
              </button>
            </div>
          )}

          {/* No live data — show onboarding state instead of empty/healthy */}
          {!briefingError && !hasLiveData && sorted.length === 0 && (
            <div className="px-5 py-6">
              <div className="text-center mb-5">
                <p className="text-2xl mb-2">🏪</p>
                <p className="text-sm font-semibold text-white mb-1">Aria is ready</p>
                <p className="text-xs text-[rgba(255,255,255,0.55)] leading-relaxed">
                  Live business activity hasn&apos;t started yet. Start using Aria POS or connect your existing POS to unlock live intelligence.
                </p>
              </div>
              <div className="space-y-2">
                <Link
                  href="/pos"
                  onClick={dismiss}
                  className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-[#178260] text-white text-xs font-semibold hover:bg-[#179968] transition-colors"
                >
                  Open Aria POS
                </Link>
                <Link
                  href="/dashboard/integrations"
                  onClick={dismiss}
                  className="flex items-center justify-center w-full py-2.5 rounded-xl border border-[rgba(255,255,255,0.1)] text-[rgba(255,255,255,0.6)] text-xs font-medium hover:text-white hover:bg-[rgba(255,255,255,0.05)] transition-colors"
                >
                  Connect existing POS
                </Link>
                <Link
                  href="/dashboard/import-data"
                  onClick={dismiss}
                  className="block text-center text-[10px] text-[rgba(255,255,255,0.5)] hover:text-[rgba(255,255,255,0.5)] transition-colors pt-1"
                >
                  Import historical data
                </Link>
              </div>
            </div>
          )}

          {/* Has live recommendations */}
          {!briefingError && sorted.length > 0 && (
            <>
              <p className="px-5 pt-3 pb-1 text-[11px] text-[rgba(255,255,255,0.55)]">
                Here&apos;s what I noticed about {business?.name}
              </p>
              <div className="overflow-y-auto max-h-[calc(100dvh-380px)] md:max-h-[calc(100vh-200px)] px-3 py-2 space-y-2">
                {sorted.map(rec => (
                  <div key={rec.id}
                    className="bg-[rgba(255,255,255,0.03)] border border-[rgba(255,255,255,0.07)] rounded-xl overflow-hidden flex">
                    <div className={`w-1 flex-shrink-0 ${PRIORITY_BAR[rec.priority]}`} />
                    <div className="flex-1 p-3.5 min-w-0">
                      <div className="flex items-start gap-2.5">
                        <span className="text-base leading-none flex-shrink-0 mt-0.5">{CATEGORY_ICON[rec.category] ?? '💡'}</span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2 mb-1">
                            <span className="text-[12px] font-semibold text-white leading-tight">{rec.title}</span>
                            {rec.trend === 'up' && <span className="text-emerald-400 text-sm flex-shrink-0">↑</span>}
                            {rec.trend === 'down' && <span className="text-red-400 text-sm flex-shrink-0">↓</span>}
                            {rec.trend === 'flat' && <span className="text-gray-400 text-sm flex-shrink-0">→</span>}
                          </div>
                          {rec.metric && (
                            <div className="mb-1.5">
                              <span className="text-xl font-bold text-white">{rec.metric}</span>
                              {rec.metric_label && (
                                <span className="text-[11px] text-[rgba(255,255,255,0.55)] ml-1.5">{rec.metric_label}</span>
                              )}
                            </div>
                          )}
                          <p className="text-[11px] text-[rgba(255,255,255,0.55)] leading-relaxed mb-2.5 whitespace-pre-wrap">{rec.description}</p>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => handleAction(rec)}
                              disabled={actionLoading === rec.id}
                              className={`text-[11px] font-semibold px-3 py-1.5 rounded-lg transition-all disabled:opacity-40 ${ACTION_BTN[rec.action_type] ?? ACTION_BTN.navigate}`}
                            >
                              {actionLoading === rec.id ? '…' : rec.action_label}
                            </button>
                            <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-semibold ${PRIORITY_BADGE[rec.priority]}`}>
                              {rec.priority}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Footer — always shown */}
          {!briefingError && (
            // MOBILE-CHECK-2 F1 (7) — on phones the floating Aria button (bottom-right, 52px at
            // bottom:24) sat on top of "Dismiss for today". The bottom padding lifts the footer
            // clear of it (and of the iOS home indicator); desktop keeps its original padding.
            <div className="px-4 pt-3 pb-[calc(92px+env(safe-area-inset-bottom))] md:py-3 border-t border-[rgba(255,255,255,0.06)]">
              {sorted.length > 0 && (
                <Link
                  href="/dashboard/ask-aria?q=Give+me+the+full+detailed+daily+briefing+for+today+including+all+insights+recommendations+and+actions"
                  onClick={dismiss}
                  className="block text-center text-[10px] text-[rgba(255,255,255,0.55)] hover:text-[#1D9E75] transition-colors mb-2"
                >
                  See full analysis in Ask Aria →
                </Link>
              )}
              <div className="flex gap-2 mb-2">
                <button
                  onClick={remindLater}
                  className="flex-1 py-2 rounded-xl text-[11px] font-medium bg-[rgba(255,255,255,0.05)] hover:bg-[rgba(255,255,255,0.08)] text-[rgba(255,255,255,0.5)] transition-colors"
                >
                  Remind in 2 hours
                </button>
                <button
                  onClick={dismiss}
                  className="flex-1 py-2 rounded-xl text-[11px] font-medium bg-[rgba(255,255,255,0.03)] hover:bg-[rgba(255,255,255,0.06)] text-[rgba(255,255,255,0.55)] transition-colors border border-[rgba(255,255,255,0.06)]"
                >
                  Dismiss for today
                </button>
              </div>
              <p className="text-center text-[9px] text-[rgba(255,255,255,0.5)]">Aria builds this brief from your own data</p>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
