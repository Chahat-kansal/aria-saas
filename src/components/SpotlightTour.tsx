'use client';
import { useEffect, useRef, useState, useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { TOUR_STEPS, buildTourNarration, ASK_ARIA_STARTERS, ARIA_ASKS_FIRST, type TourData } from '@/lib/tour-steps';

interface TourResponse {
  step: string;
  completed_steps: string[];
  dismissed: boolean;
  business_name: string;
  industry: string;
  product_count: number;
  slug: string | null;
  automations: string[];
  error?: string;
}

const MANUAL_ADVANCE_KEYS = new Set(['products', 'cx_app', 'ask_aria', 'aria_runs']);

const SESSION_SNOOZE_KEY = 'aria_tour_snoozed';
const POLL_MS = 4000;

// SPOTLIGHT-TOUR-1 — mounted in dashboard/layout.tsx and pos/layout.tsx (the
// two owner-only layouts) so it works across BOTH /dashboard and /pos routes.
// The old TourSpotlight was only rendered inside /dashboard/layout.tsx even
// though 2 of its 5 data-tour anchors (add_product, test_sale) live on /pos
// pages — meaning those tooltips could never actually fire.
//
// CX-LEAK-1 — this used to be mounted at the ROOT layout instead, which also
// wraps the customer-facing /[slug] CX app: an owner's own Supabase session
// (e.g. logged into their dashboard in another tab) made the tour render on
// a completely unrelated business's customer wallet page, showing THAT
// owner's tour state ("Global Liquor") over the CX page being viewed ("Sip
// Café"). Moving the mount fixes the root cause, but this component also
// belt-and-braces refuses to fetch/render outside the two owner route
// prefixes, in case a future layout change reintroduces it somewhere it
// shouldn't be.
const OWNER_ROUTE_PREFIXES = ['/dashboard', '/pos'];

export function SpotlightTour() {
  // CANOPY-OS-1 — in a Canopy window the tour would sit over every app at once. It still runs in Aria itself.
  const inWindow = typeof window !== 'undefined' && window.self !== window.top;
  const pathname = usePathname();
  const router = useRouter();
  const isOwnerRoute = OWNER_ROUTE_PREFIXES.some(p => pathname === p || pathname.startsWith(p + '/'));
  const [data, setData] = useState<TourResponse | null>(null);
  const [snoozed, setSnoozed] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  // Some anchors are conditionally rendered behind the real page's OWN async
  // state (e.g. test_sale's Charge button only exists once the register is
  // open — until then the page shows "Open Register to Sell" instead), not
  // just slow to hydrate. A single fixed-delay retry can lose that race
  // and leave the overlay blocking the page forever. anchorGaveUp fails the
  // overlay OPEN after a bounded wait so the owner is never trapped, while
  // the MutationObserver below keeps watching so the real highlight still
  // attaches whenever the anchor does eventually appear.
  const [anchorGaveUp, setAnchorGaveUp] = useState(false);
  const elRef = useRef<HTMLElement | null>(null);
  const origStyle = useRef<{ boxShadow: string; position: string; zIndex: string } | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchProgress = useCallback(async () => {
    if (!isOwnerRoute || inWindow) { setData(null); return; }
    try {
      const res = await fetch('/api/onboarding-tour', { cache: 'no-store' });
      if (!res.ok) { setData(null); return; }
      const json = await res.json() as TourResponse;
      if (json.error) { setData(null); return; }
      setData(json);
    } catch { /* silent — tour just doesn't show */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwnerRoute]);

  useEffect(() => {
    try { setSnoozed(sessionStorage.getItem(SESSION_SNOOZE_KEY) === '1'); } catch { /* ignore */ }
    fetchProgress();
  }, [fetchProgress]);

  const currentStepDef = data ? TOUR_STEPS.find(s => s.key === data.step) ?? null : null;
  const isLastStepDone = !!data && data.step === TOUR_STEPS[TOUR_STEPS.length - 1].key
    && data.completed_steps.includes(TOUR_STEPS[TOUR_STEPS.length - 1].key);

  const clearHighlight = useCallback(() => {
    if (elRef.current && origStyle.current) {
      elRef.current.style.boxShadow = origStyle.current.boxShadow;
      elRef.current.style.position = origStyle.current.position;
      elRef.current.style.zIndex = origStyle.current.zIndex;
    }
    elRef.current = null;
    origStyle.current = null;
    setRect(null);
  }, []);

  // Find + highlight the target element on the current page, if this step has one.
  useEffect(() => {
    clearHighlight();
    setAnchorGaveUp(false);
    if (!currentStepDef?.dataTourId) return;
    const dataTourId = currentStepDef.dataTourId;

    const tryFind = () => {
      const el = document.querySelector<HTMLElement>('[data-tour="' + dataTourId + '"]');
      if (!el) return false;
      elRef.current = el;
      origStyle.current = { boxShadow: el.style.boxShadow, position: el.style.position, zIndex: el.style.zIndex };
      el.style.boxShadow = '0 0 0 9999px rgba(10,14,17,0.75)';
      el.style.position = 'relative';
      el.style.zIndex = '9999';
      setRect(el.getBoundingClientRect());
      setAnchorGaveUp(false);
      return true;
    };

    if (tryFind()) return () => clearHighlight();

    // Watch the DOM (not a single fixed-delay retry) until the anchor
    // actually appears — it may depend on the target page's own async
    // state (register open, data finished loading), which can take far
    // longer than one retry. Keeps watching for as long as this step is
    // current, so the highlight still attaches whenever it shows up.
    const observer = new MutationObserver(() => { if (tryFind()) observer.disconnect(); });
    observer.observe(document.body, { childList: true, subtree: true });
    // Separately: stop BLOCKING the page after a bounded wait regardless of
    // whether the anchor was found, so an anchor that's legitimately not
    // there yet (or never will be) can never trap the owner behind the dim
    // overlay — the observer keeps running in case it appears later.
    const giveUp = setTimeout(() => setAnchorGaveUp(true), 15_000);

    return () => { observer.disconnect(); clearTimeout(giveUp); clearHighlight(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStepDef?.key, pathname]);

  // Poll for real-data completion only while a target element is actually
  // found on the current page (i.e. the owner is actively on the right page).
  useEffect(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    if (!rect || !currentStepDef?.dataTourId) return;
    pollRef.current = setInterval(fetchProgress, POLL_MS);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [rect, currentStepDef, fetchProgress]);

  async function skip() {
    clearHighlight();
    setData(null);
    await fetch('/api/onboarding-tour', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dismissed: true }),
    });
  }

  function remindLater() {
    clearHighlight();
    try { sessionStorage.setItem(SESSION_SNOOZE_KEY, '1'); } catch { /* ignore */ }
    setSnoozed(true);
  }

  async function advanceManualStep(key: string) {
    const res = await fetch('/api/onboarding-tour', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ complete_step: key }),
    });
    if (res.ok) fetchProgress();
  }

  // Escape hatch — moves past THIS step specifically (unlike "Skip tour",
  // which dismisses all of them, or "Remind me later", which snoozes the
  // whole session). Works for every step, not just the manual-advance ones,
  // so a broken/unreachable CTA can never trap the owner here.
  async function skipStep() {
    if (!currentStepDef) return;
    clearHighlight();
    const res = await fetch('/api/onboarding-tour', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ skip_step: currentStepDef.key }),
    });
    if (res.ok) fetchProgress();
  }

  if (inWindow || !isOwnerRoute || !data || data.dismissed || snoozed || isLastStepDone || !currentStepDef) return null;

  const tourData: TourData = {
    businessName: data.business_name, industry: data.industry, productCount: data.product_count, slug: data.slug,
    automations: data.automations ?? [],
  };
  const narration = buildTourNarration(currentStepDef, tourData);
  const stepNum = TOUR_STEPS.findIndex(s => s.key === currentStepDef.key) + 1;

  const onTargetPage = !!rect;
  const isInformational = !currentStepDef.dataTourId;
  const onHrefPath = !!currentStepDef.href
    && (pathname === currentStepDef.href || pathname.startsWith(currentStepDef.href + '/'));
  // Informational steps (no in-page anchor, e.g. cx_app) still navigate
  // somewhere real via the CTA — once the owner has actually arrived there,
  // that page must be usable too, not permanently dimmed-and-blocked.
  const arrivedAtDestination = isInformational && onHrefPath;
  // True whenever there's a real, live feature under the tour card right
  // now (an anchored highlight found on this page, an informational step's
  // own destination page, or the anchor-wait gave up) — the overlay must
  // never dim OR capture clicks over the real page, or the owner is
  // trapped: can't use it, can't progress (the real signal that completes
  // these steps only fires once they've actually interacted with it).
  const interactive = onTargetPage || arrivedAtDestination || anchorGaveUp;

  // Position: anchored below the highlighted element when found, else a
  // fixed floating card (bottom-right) so the tour is always visible
  // regardless of which page the owner is currently on.
  const cardWidth = currentStepDef.key === 'aria_runs' ? 420 : 320;
  const cardStyle: React.CSSProperties = onTargetPage
    ? {
        position: 'fixed',
        top: Math.min(window.innerHeight - 220, (rect as DOMRect).bottom + 14),
        left: Math.max(12, Math.min(window.innerWidth - cardWidth - 12, (rect as DOMRect).left)),
        width: cardWidth,
      }
    : { position: 'fixed', bottom: 24, right: 24, width: cardWidth };

  return (
    <>
      <div
        className="fixed inset-0"
        style={{
          zIndex: 9997,
          background: interactive ? 'transparent' : (isInformational ? 'rgba(10,14,17,0.6)' : 'rgba(10,14,17,0.55)'),
          // The cutout: once the real feature is on screen, this overlay
          // must let every click pass straight through to it, regardless
          // of the highlighted element's own stacking context (its inline
          // z-index only wins locally — it can't be trusted to outrank a
          // fixed full-screen sibling on every page).
          pointerEvents: interactive ? 'none' : 'auto',
        }}
      />

      <div
        style={{
          ...cardStyle,
          zIndex: 10000,
          background: '#141914',
          border: '1px solid rgba(127,184,151,0.35)',
          borderRadius: 16,
          padding: '18px 20px',
          boxShadow: '0 12px 40px rgba(0,0,0,0.5)',
          fontFamily: 'Inter, sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span style={{
            fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic', fontSize: 13, fontWeight: 600, color: '#7FB897',
          }}>
            aria
          </span>
          <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)' }}>· step {stepNum} of {TOUR_STEPS.length}</span>
        </div>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: '#E8EDE7', margin: '0 0 6px' }}>{currentStepDef.title}</h3>
        <p style={{ fontSize: 12.5, lineHeight: 1.5, color: 'rgba(232,237,231,0.8)', margin: '0 0 14px' }}>{narration}</p>

        {currentStepDef.key === 'cx_app' && data.slug && (
          <a
            href={'/' + data.slug} target="_blank" rel="noopener noreferrer"
            onClick={() => advanceManualStep('cx_app')}
            style={{ display: 'block', marginBottom: 12, fontSize: 12, color: '#7FB897', wordBreak: 'break-all' }}
          >
            ariaos.site/{data.slug} ↗
          </a>
        )}

        {/* Ask Aria familiarisation — tappable starter chips, grounded in real
            data via the existing /dashboard/ask-aria?q= auto-send. That page's
            own backend (circuit-breaker + Gemini/OpenAI fallback) already
            guarantees a real grounded answer even at $0 Anthropic credits. */}
        {currentStepDef.key === 'ask_aria' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
            {ASK_ARIA_STARTERS.map(q => (
              <button
                key={q}
                onClick={() => { advanceManualStep('ask_aria'); router.push('/dashboard/ask-aria?q=' + encodeURIComponent(q)); }}
                style={{
                  textAlign: 'left', padding: '9px 12px', borderRadius: 10,
                  border: '1px solid rgba(127,184,151,0.3)', background: 'rgba(127,184,151,0.08)',
                  color: '#E8EDE7', fontSize: 12, cursor: 'pointer',
                }}
              >
                {q}
              </button>
            ))}
          </div>
        )}

        {/* "What I run for you" — the co-owner pitch, grounded in actually
            enabled automations for this business (never a marketing list). */}
        {currentStepDef.key === 'aria_runs' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
            <div>
              <p style={{ fontSize: 10, fontWeight: 700, color: '#7FB897', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>I handle automatically</p>
              {tourData.automations.length === 0 ? (
                <p style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.55)' }}>Turn on loyalty and briefings above to see this fill in.</p>
              ) : (
                <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {tourData.automations.map(a => (
                    <li key={a} style={{ fontSize: 11.5, color: 'rgba(232,237,231,0.85)' }}>✓ {a}</li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p style={{ fontSize: 10, fontWeight: 700, color: '#E0A458', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 6 }}>I&apos;ll ask you first</p>
              <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 5 }}>
                {ARIA_ASKS_FIRST.map(a => (
                  <li key={a} style={{ fontSize: 11.5, color: 'rgba(232,237,231,0.85)' }}>→ {a}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          {currentStepDef.key !== 'ask_aria' && (isInformational || !onTargetPage)
            // Once the anchor-wait has given up AND the owner is already on
            // this step's own page (e.g. test_sale's register genuinely
            // isn't open yet), re-showing "Take me to the POS" would just
            // navigate to where they already are — hide it; Skip this step
            // (always visible below) is the real way forward here.
            && !(anchorGaveUp && onHrefPath && !isInformational) && (
            <button
              onClick={() => {
                // Manual-advance steps (no real-data signal to auto-detect
                // completion from) mark themselves done on click — but if
                // they also have a real destination (products -> the products
                // list, cx_app -> the share hub), the CTA must actually take
                // the owner there too, not just dismiss the card in place.
                // aria_runs has no href (final recap step, nothing to open).
                if (MANUAL_ADVANCE_KEYS.has(currentStepDef.key)) {
                  advanceManualStep(currentStepDef.key);
                  if (currentStepDef.href) router.push(currentStepDef.href);
                } else if (currentStepDef.href) {
                  router.push(currentStepDef.href);
                }
              }}
              style={{
                flex: 1, padding: '8px 14px', borderRadius: 10, border: 'none',
                background: '#7FB897', color: '#0E1411', fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
              }}
            >
              {currentStepDef.ctaLabel}
            </button>
          )}
        </div>
        <div style={{ display: 'flex', gap: 14, justifyContent: 'flex-end' }}>
          <button onClick={skipStep} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.55)', fontSize: 11, cursor: 'pointer', padding: 0 }}>
            Skip this step
          </button>
          <button onClick={remindLater} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.55)', fontSize: 11, cursor: 'pointer', padding: 0 }}>
            Remind me later
          </button>
          <button onClick={skip} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.55)', fontSize: 11, cursor: 'pointer', padding: 0 }}>
            Skip tour
          </button>
        </div>
      </div>
    </>
  );
}
