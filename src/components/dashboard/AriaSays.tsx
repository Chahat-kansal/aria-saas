'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { afterTheRest } from '@/lib/query/turn'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { claimPageInsight, ariaSaysView } from '@/lib/aria/aria-says-registry'
import { insightAction } from '@/lib/ui/insight-link'
import { stripMarkdownToPlainText } from '@/lib/aria/markdown-lite'

type Priority = 'info' | 'warning' | 'critical'
interface InsightResult { insight: string | null; priority?: Priority; link?: string; no_data?: boolean }

// Per-browser cache: 1 hour per business+page (null insights get a shorter 5-min TTL
// so the banner retries once real data arrives).
const CACHE_KEY = (bid: string, page: string) => `aria-says:${bid}:${page}`
const CACHE_TTL_MS = 60 * 60 * 1000
const NULL_CACHE_TTL_MS = 5 * 60 * 1000
const REFRESH_EVENT = 'aria-says:refresh'

// Clears the cached insight for a page and asks any mounted AriaSays banner for
// that page to regenerate. Call after a data mutation (invoice paid, parcel
// delivered, customer added…) so the banner stops showing pre-mutation numbers.
export function invalidateAriaInsight(businessId: string | null | undefined, page: string) {
  try {
    sessionStorage.removeItem(CACHE_KEY(businessId ?? 'self', page))
    if (businessId) sessionStorage.removeItem(CACHE_KEY('self', page))
  } catch (e) { console.error('[non-fatal]', e) }
  try {
    window.dispatchEvent(new CustomEvent(REFRESH_EVENT, { detail: { page } }))
  } catch (e) { console.error('[non-fatal]', e) }
}

// TEAM-7 — the names are set only inside the Team section, which is light; everywhere else the colour beside each one is used, as before.
const COLORS: Record<Priority, { bg: string; border: string; text: string; dim: string }> = {
  critical: { bg: 'rgba(239,68,68,0.06)', border: 'rgba(239,68,68,0.25)', text: 'var(--team-bad, #F87171)', dim: 'var(--team-bad, rgba(248,113,113,0.9))' },
  warning:  { bg: 'rgba(245,158,11,0.06)', border: 'rgba(245,158,11,0.25)', text: 'var(--team-warn, #F59E0B)', dim: 'var(--team-warn, rgba(245,158,11,0.9))' },
  info:     { bg: 'rgba(127,184,151,0.06)', border: 'rgba(127,184,151,0.25)', text: 'var(--team-accent, #7FB897)', dim: 'var(--team-quiet, rgba(127,184,151,0.9))' },
}

interface Props {
  businessId: string | null | undefined
  page: string
  pageData?: Record<string, unknown>
  dismissable?: boolean
}

export function AriaSays({ businessId, page, pageData, dismissable = true }: Props) {
  const [result, setResult] = useState<InsightResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [dismissed, setDismissed] = useState(false)
  const [error, setError] = useState(false)
  // Tracks whether we've already done one auto-retry for a null insight.
  // FIX-HONESTY-1 — the auto-retry is no longer fired (one request per view); the ref is kept
  // because the Regenerate/Retry/refresh paths still reset it.
  const retriedRef = useRef(false)
  // FIX-MOBILE-2 + FIX-HONESTY-1 — the page path, for self-link handling and the insight claim.
  const pathname = usePathname() ?? ''
  // FIX-HONESTY-1 — claim this page so the shell's AwarenessBar strip does not fetch and show the
  // same advice a second time. See lib/aria/aria-says-registry.ts.
  useEffect(() => claimPageInsight(pathname), [pathname])

  const load = useCallback((force: boolean) => {
    let cancelled = false
    const cacheBid = businessId ?? 'self'

    if (!force) {
      try {
        const raw = sessionStorage.getItem(CACHE_KEY(cacheBid, page))
        if (raw) {
          const cached = JSON.parse(raw) as { at: number; data: InsightResult }
          const ttl = cached.data.insight ? CACHE_TTL_MS : NULL_CACHE_TTL_MS
          if (Date.now() - cached.at < ttl) {
            setResult(cached.data); setLoading(false); return () => { cancelled = true }
          }
        }
      } catch { /* fall through */ }
    }

    setLoading(true); setError(false)
    // The page's own figures go first; pressing Retry or Regenerate asks at once.
    const ask = () => fetch(force ? '/api/aria/page-insight?fresh=true' : '/api/aria/page-insight', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ business_id: businessId ?? undefined, page, page_data: pageData ?? null, fresh: force }),
    })
    ;(force ? ask() : afterTheRest(ask))
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then((d: InsightResult) => {
        if (cancelled) return
        setResult(d)
        try { sessionStorage.setItem(CACHE_KEY(cacheBid, page), JSON.stringify({ at: Date.now(), data: d })) } catch (e) { console.error('[non-fatal]', e) }
      })
      .catch(() => { if (!cancelled) setError(true) })
      .finally(() => { if (!cancelled) setLoading(false) })

    return () => { cancelled = true }
  }, [businessId, page, pageData])

  useEffect(() => load(false), [load])

  // FIX-HONESTY-1 — Task 16's automatic second (fresh, paid) call for a null insight is retired.
  // When it ALSO came back null the card had no final state and showed "Give me a moment, I'm
  // thinking about this…" for good (phone audit: dynamic-pricing, ad-network, bundles, marketplace,
  // in-store, shift-reports, seo, variance, missed-demand, staff). A null answer is now final and
  // said plainly; the owner can still ask again with Regenerate, which forces a fresh call.

  // Regenerate when a mutation on this page fires invalidateAriaInsight().
  useEffect(() => {
    function onRefresh(e: Event) {
      const detail = (e as CustomEvent).detail as { page?: string } | undefined
      if (!detail || detail.page === page) {
        retriedRef.current = false  // allow a fresh auto-retry after forced invalidation
        load(true)
      }
    }
    window.addEventListener(REFRESH_EVENT, onRefresh)
    return () => window.removeEventListener(REFRESH_EVENT, onRefresh)
  }, [load, page])

  if (dismissed) return null

  const priority: Priority = result?.priority ?? 'info'
  const c = COLORS[priority]

  // Error state: show a subtle message instead of hiding entirely.
  // Owner needs to know Aria isn't working, not see a blank space.
  if (error) {
    return (
      <div role="status" style={{ borderRadius: 12, padding: '10px 16px', background: COLORS.info.bg, border: '1px solid ' + COLORS.info.border, marginBottom: 16, display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ fontSize: 14 }}>✦</span>
        <p style={{ fontSize: 12, color: COLORS.info.dim, margin: 0, fontStyle: 'italic', flex: 1 }}>
          Aria couldn&apos;t load right now — try refreshing the page.
        </p>
        <button onClick={() => { setError(false); retriedRef.current = false; load(true) }}
          style={{ fontSize: 11, color: COLORS.info.text, background: 'none', border: '1px solid ' + COLORS.info.border, borderRadius: 6, padding: '3px 8px', cursor: 'pointer' }}>
          Retry
        </button>
      </div>
    )
  }

  const NO_DATA_MSGS: Record<string, string> = {
    sales: 'Connect your POS and complete a sale to see sales insights.',
    invoices: 'Create and send an invoice to see invoice insights.',
    customers: 'Add your first customer or import from POS to see customer insights.',
    'weekly-reports': 'Generate your first weekly report to see trends here.',
    'shift-reports': 'Complete a shift close to see cash reconciliation insights.',
    // FIX-ROUND-3A P6 (audit N12) — the audit lives on the SEO page itself, not under Settings.
    // FIX-ROUND-4A P7 (audit N12) — "Run audit" only exists once a website is connected; before that the
    // only control is "Preview & confirm". Name both, in the order the owner meets them.
    seo: 'No SEO audit yet. If your website isn’t connected, paste its URL and tap “Preview & confirm”, then tap “Run audit”.',
    // FIX-ROUND-3A P6 (N11 / rows 46, 48) — honest empty states for the newly separated keys.
    orders: "Tap “Generate this week's order” or create a purchase order to see ordering insights.",
    delivery: 'No delivery-platform orders in the last 30 days yet. Connect a platform on this page to see insights.',
    'parcel-tracking': 'Track your first parcel to see carrier insights.',
    competitors: 'Run a competitor scan to see how you compare locally.',
    'profit-leaks': 'Process some sales so Aria can identify profit improvement opportunities.',
    staff: 'Add a staff member and log some shifts to see staff insights.',
    'cash-flow': 'Record some expenses or complete a cash session to see cash-flow insights.',
    reorder: 'Track inventory and complete some sales to see reorder forecasts.',
  }
  const view = ariaSaysView({ loading, error, result })
  const emptyMsg = view === 'no_data'
    ? (NO_DATA_MSGS[page] ?? 'No data yet for this section — complete some actions to see insights.')
    : 'Aria has nothing to add on this page right now.'

  return (
    <div role="status" aria-live="polite"
      style={{ borderRadius: 12, padding: '12px 16px', background: c.bg, border: '1px solid ' + c.border, marginBottom: 16, display: 'flex', alignItems: 'flex-start', gap: 12 }}>
      <div style={{ width: 28, height: 28, borderRadius: '50%', background: c.bg, border: '1px solid ' + c.border, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 14 }}>
        ✦
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: 10, fontWeight: 700, color: c.text, textTransform: 'uppercase', letterSpacing: '0.08em', margin: 0 }}>Aria says</p>
        {loading ? (
          <div style={{ marginTop: 6, height: 14, width: '70%', background: 'var(--team-up, rgba(255,255,255,0.06))', borderRadius: 4, animation: 'aria-shimmer 1.4s linear infinite', backgroundImage: 'linear-gradient(90deg, rgba(255,255,255,0.04) 0%, var(--team-rule, rgba(255,255,255,0.12)) 50%, rgba(255,255,255,0.04) 100%)', backgroundSize: '200% 100%' }} />
        ) : result?.insight ? (
          <p style={{ fontSize: 13, lineHeight: 1.55, color: 'var(--team-ink, rgba(255,255,255,0.92))', margin: '4px 0 0' }}>{stripMarkdownToPlainText(result.insight)}</p>
        ) : (
          <div>
            <p style={{ fontSize: 12, color: c.dim, margin: '4px 0 0', fontStyle: 'italic' }}>{emptyMsg}</p>
            {(view === 'no_data' || view === 'nothing') && (
              <button
                onClick={() => { retriedRef.current = false; load(true) }}
                style={{ marginTop: 6, fontSize: 11, color: c.text, background: 'none', border: '1px solid ' + c.border, borderRadius: 6, padding: '3px 8px', cursor: 'pointer', fontFamily: 'inherit' }}
              >
                Regenerate
              </button>
            )}
          </div>
        )}
        {(() => {
          if (loading) return null
          const action = insightAction(result?.link, pathname, result?.insight)
          if (!action) return null
          return (
            <Link href={action.href} style={{ display: 'inline-block', marginTop: 6, fontSize: 11, color: c.text, fontWeight: 600, textDecoration: 'none' }}>
              {action.label}
            </Link>
          )
        })()}
      </div>
      <Link href={`/dashboard/ask-aria?topic=${encodeURIComponent(page)}`}
        style={{ fontSize: 10, color: c.dim, fontWeight: 600, textDecoration: 'none', flexShrink: 0, padding: '4px 8px', borderRadius: 6, border: '1px solid ' + c.border }}>
        Ask more
      </Link>
      {dismissable && (
        <button onClick={() => setDismissed(true)}
          style={{ background: 'none', border: 'none', color: c.dim, cursor: 'pointer', fontSize: 16, lineHeight: 1, padding: 0, flexShrink: 0 }}
          aria-label="Dismiss">×</button>
      )}
      <style jsx>{`
        @keyframes aria-shimmer {
          0% { background-position: 200% 0; }
          100% { background-position: -200% 0; }
        }
      `}</style>
    </div>
  )
}
