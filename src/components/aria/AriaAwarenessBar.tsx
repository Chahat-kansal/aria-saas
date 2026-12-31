'use client';
import { useState, useEffect, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import { useReader } from '@/lib/query/use-read';
import { useBusinessContext } from '@/components/providers/BusinessProvider';
import { isPageInsightClaimed, ARIA_SAYS_CLAIM_EVENT, normalisePath } from '@/lib/aria/aria-says-registry';

// FIX-HONESTY-1 — how long the strip waits for the page's own "Aria says" card to claim the page
// before it spends a request of its own. Effects run before the card's (the strip is an earlier
// sibling), so without the wait it always fired first.
const CLAIM_GRACE_MS = 400;
/** SPEED-2 — the page's own figures load first; the remark is asked for after them. */
const AFTER_THE_PAGE_MS = 2500;
import { insightAction } from '@/lib/ui/insight-link';
import { stripMarkdownToPlainText } from '@/lib/aria/markdown-lite';

interface Insight {
  insight: string;
  priority: 'info' | 'warning' | 'critical';
  link?: string;
}

const BORDER: Record<string, string> = {
  info:     'border-l-[#1D9E75] bg-[rgba(29,158,117,0.04)]',
  warning:  'border-l-amber-500 bg-[rgba(245,158,11,0.04)]',
  critical: 'border-l-red-500 bg-[rgba(239,68,68,0.05)]',
};
const TEXT: Record<string, string> = {
  info:     'text-[rgba(255,255,255,0.55)]',
  warning:  'text-amber-200/70',
  critical: 'text-red-300/80',
};
const DOT: Record<string, string> = {
  info:     'bg-[#1D9E75]',
  warning:  'bg-amber-500',
  critical: 'bg-red-500',
};

// Page slug from pathname
function pageSlug(pathname: string): string {
  const stripped = pathname.replace('/dashboard/', '').replace('/pos/', '').replace(/\/$/, '');
  if (!stripped || stripped === 'dashboard' || stripped === 'pos') return 'dashboard';
  return stripped;
}

const SESSION_KEY = (page: string, bid: string) => `aria_insight_${page}_${bid}`;
const CACHE_TTL = 60 * 60 * 1000; // 1 hour
const NOTHING_TTL = 10 * 60 * 1000; // SPEED-2 — "nothing to say" was forgotten, so it was asked again on every visit

export function AriaAwarenessBar() {
  const { business } = useBusinessContext();
  const pathname = usePathname();
  const [insight, setInsight] = useState<Insight | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [loading, setLoading] = useState(false);
  // FIX-HONESTY-1 — true when the page has its own "Aria says" card: the strip then neither fetches
  // nor renders, so one page view is one insight request and the advice is shown once.
  const [claimedByCard, setClaimedByCard] = useState(false);

  const page = pageSlug(pathname);
  const cacheKey = business?.id ? SESSION_KEY(page, business.id) : null;

  const read = useReader();
  const fetchInsight = useCallback(async () => {
    if (!business?.id || dismissed) return;
    if (isPageInsightClaimed(pathname)) { setClaimedByCard(true); return; }

    // Check sessionStorage cache
    if (cacheKey) {
      try {
        const cached = sessionStorage.getItem(cacheKey);
        if (cached) {
          const { data, ts } = JSON.parse(cached);
          if (Date.now() - ts < (data?.insight ? CACHE_TTL : NOTHING_TTL)) { if (data?.insight) setInsight(data); return; }
        }
      } catch (e) { console.warn('[non-fatal]', e) }
    }

    setLoading(true);
    try {
      const data = await read<Insight>('/api/aria/page-insight', { body: { business_id: business.id, page }, costly: true, quiet: true });
      if (data.insight) setInsight(data);
      if (cacheKey) {
        try { sessionStorage.setItem(cacheKey, JSON.stringify({ data, ts: Date.now() })); } catch (e) { console.warn('[non-fatal]', e) }
      }
    } catch { /* silent — awareness bar is non-critical */ }
    setLoading(false);
  }, [business?.id, page, dismissed, cacheKey, pathname, read]);

  useEffect(() => {
    setInsight(null);
    setDismissed(false);
    setClaimedByCard(isPageInsightClaimed(pathname));
    const t = setTimeout(() => { void fetchInsight(); }, CLAIM_GRACE_MS + AFTER_THE_PAGE_MS);
    return () => clearTimeout(t);
  }, [fetchInsight, pathname]);

  // A card that mounts after the grace window (pages that render it once their data loads) still
  // takes the page over — the strip hides rather than showing the same advice twice.
  useEffect(() => {
    const here = normalisePath(pathname);
    function onClaim(e: Event) {
      const p = (e as CustomEvent).detail?.path as string | undefined;
      if (p === here) setClaimedByCard(true);
    }
    window.addEventListener(ARIA_SAYS_CLAIM_EVENT, onClaim);
    return () => window.removeEventListener(ARIA_SAYS_CLAIM_EVENT, onClaim);
  }, [pathname]);

  if (claimedByCard || dismissed || (!loading && !insight)) return null;

  const priority = insight?.priority ?? 'info';

  return (
    <div
      className={`flex items-center gap-3 px-4 py-2 border-l-2 flex-shrink-0 ${BORDER[priority]}`}
      style={{ minHeight: '36px' }}
    >
      {loading && !insight ? (
        <div className="flex gap-1">
          {[0, 1, 2].map(i => (
            <div key={i} className={`w-1 h-1 rounded-full ${DOT.info}`}
              style={{ animation: `ariapulse 1.4s ease-in-out ${i * 0.2}s infinite`, opacity: 0.4 }} />
          ))}
        </div>
      ) : insight ? (
        <>
          <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${DOT[priority]}`} />
          <p className={`text-xs flex-1 min-w-0 ${TEXT[priority]}`}>
            {/* FIX-ROUND-3B (N16) — a real space after the label: the text read "Aria:No reorder alerts…" when copied or read aloud. */}
            <span className="font-medium text-[rgba(255,255,255,0.55)]">Aria:</span>{' '}
            {stripMarkdownToPlainText(insight.insight)}
          </p>
          {(() => {
            // FIX-MOBILE-2 — the strip's "→" never links back to the page it is on (see insight-link.ts).
            const action = insightAction(insight.link, pathname, insight.insight);
            if (!action) return null;
            return (
              <a href={action.href} aria-label={action.label}
                className="text-[11px] text-[#1D9E75] hover:text-[#8ff1c9] transition-colors flex-shrink-0 ml-2">
                →
              </a>
            );
          })()}
        </>
      ) : null}
      <button
        onClick={() => setDismissed(true)}
        className="text-[rgba(255,255,255,0.5)] hover:text-[rgba(255,255,255,0.5)] transition-colors text-sm leading-none flex-shrink-0 ml-1"
        aria-label="Dismiss insight"
      >
        ×
      </button>
      <style jsx>{`
        @keyframes ariapulse {
          0%, 60%, 100% { opacity: 0.3; transform: scale(0.8); }
          30% { opacity: 1; transform: scale(1); }
        }
      `}</style>
    </div>
  );
}
