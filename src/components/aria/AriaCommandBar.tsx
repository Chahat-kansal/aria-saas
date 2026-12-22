'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useBusinessContext } from '@/components/providers/BusinessProvider';
import {
  matchThreadTitles, mergeThreadHits, threadHref, askHref, needsFullLoad,
  type PaletteThreadSource, type PaletteThreadHit,
} from '@/lib/aria/palette-threads';
import { rankNav } from '@/lib/ui/palette-rank';
import { searchGrow } from '@/components/motion/enhancers';

/**
 * PARITY-15A — the palette can be opened from anywhere without a keyboard (the mobile top bar's
 * search button) and can open the shortcut sheet. Window events, so neither component imports the
 * other and neither owns the other's state.
 */
export const OPEN_COMMAND_EVENT = 'aria:open-command';
export const OPEN_SHORTCUTS_EVENT = 'aria:open-shortcuts';

interface NavResult {
  type: 'nav';
  label: string;
  href: string;
  description: string;
  icon: string;
}

interface AnswerResult {
  type: 'answer';
  text: string;
}

interface ActionResult {
  type: 'action';
  label: string;
  href: string;
  description: string;
}

/** PARITY-15A PHASE 1 — a past Ask thread, opened at `/dashboard/ask-aria?c=<id>`. */
interface ThreadResult {
  type: 'thread';
  id: string;
  label: string;
  href: string;
  description: string;
  pinned: boolean;
}

/** PARITY-15A PHASE 1 — "Ask Aria this" in a new thread, through the main Ask brain. */
interface AskResult {
  type: 'ask';
  label: string;
  href: string;
  description: string;
}

/** PARITY-15A PHASE 2 — opens the keyboard shortcut sheet (reachable on a phone, where `?` is not). */
interface SheetResult {
  type: 'sheet';
  label: string;
  description: string;
}

type Result = NavResult | AnswerResult | ActionResult | ThreadResult | AskResult | SheetResult;

const NAV_ROUTES: NavResult[] = [
  { type: 'nav', label: 'Dashboard', href: '/dashboard', description: 'Daily briefing and overview', icon: '📊' },
  { type: 'nav', label: 'Ask Aria', href: '/dashboard/ask-aria', description: 'Chat with your business intelligence', icon: '✦' },
  { type: 'nav', label: 'Profit Leaks', href: '/dashboard/profit-leaks', description: 'Find where money is being lost', icon: '💰' },
  { type: 'nav', label: 'Customer Winback', href: '/dashboard/winback', description: 'Re-engage lapsed customers', icon: '👥' },
  { type: 'nav', label: 'Reviews', href: '/dashboard/reviews', description: 'Manage and reply to customer reviews', icon: '⭐' },
  { type: 'nav', label: 'Smart Reorder', href: '/dashboard/reorder', description: 'Products that need reordering', icon: '📦' },
  { type: 'nav', label: 'Staff', href: '/dashboard/staff', description: 'Team management and compliance', icon: '👤' },
  { type: 'nav', label: 'Stock', href: '/dashboard/warehouse/stock', description: 'Warehouse stock overview', icon: '🏭' },
  { type: 'nav', label: 'Variance', href: '/dashboard/variance', description: 'Track stock discrepancies', icon: '📉' },
  { type: 'nav', label: 'Recipes', href: '/dashboard/recipes', description: 'Recipe management and training', icon: '🍳' },
  { type: 'nav', label: 'Sell', href: '/pos/terminal', description: 'Open the POS terminal', icon: '🏪' },
  { type: 'nav', label: 'Products', href: '/pos/products', description: 'Manage product catalogue', icon: '📋' },
  { type: 'nav', label: 'Tables', href: '/pos/tables', description: 'Table management for hospitality', icon: '🪑' },
  { type: 'nav', label: 'Kitchen', href: '/pos/kitchen', description: 'Kitchen display system', icon: '👨‍🍳' },
  { type: 'nav', label: 'Purchase Orders', href: '/pos/orders', description: 'Manage supplier orders', icon: '🛒' },
  // FIX-ROUND-4B — the owner's Customers page was missing; the POS list is labelled as such (page-titles.ts).
  { type: 'nav', label: 'Customers', href: '/dashboard/customers', description: 'Customer insights, segments and history', icon: '👥' },
  { type: 'nav', label: 'POS customers', href: '/pos/customers', description: 'Customer management', icon: '👥' },
  { type: 'nav', label: 'Reports', href: '/pos/reports', description: 'Sales and performance reports', icon: '📈' },
  { type: 'nav', label: 'Settings', href: '/pos/settings', description: 'POS configuration', icon: '⚙️' },
  { type: 'nav', label: 'Website Chat', href: '/dashboard/website-chat', description: 'Customer website AI assistant', icon: '💬' },
];

// FIX-ROUND-4B — same filter and cap as before; now ranked (exact label first, dashboard routes first
// for an owner in the dashboard). See lib/ui/palette-rank.ts.
function searchNav(query: string, pathname?: string | null): NavResult[] {
  return rankNav(NAV_ROUTES, query, pathname, 5);
}

const QUICK_ACTIONS = [
  { label: 'What should I do today?', icon: '🌅' },
  { label: 'Show me my profit leaks', icon: '💸' },
  { label: 'Which customers need a winback?', icon: '📱' },
  { label: 'What should I reorder?', icon: '📦' },
];

export function AriaCommandBar() {
  const router = useRouter();
  const pathname = usePathname();
  const { business } = useBusinessContext();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();
  // PARITY-15A — past Ask threads matched by title (instant) and by full text (debounced)
  const [threadHits, setThreadHits] = useState<PaletteThreadHit[]>([]);
  const [threadNote, setThreadNote] = useState<string | null>(null);
  const threadIndexRef = useRef<PaletteThreadSource[] | null>(null);
  // PARITY-15A PHASE 3 — focus returns to whatever had it before the palette opened
  const returnFocusRef = useRef<HTMLElement | null>(null);

  // Cmd/Ctrl+K listener
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setOpen(v => !v);
      }
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // PARITY-15A — opened by the mobile search button (no keyboard on a phone)
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_COMMAND_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_COMMAND_EVENT, onOpen);
  }, []);

  // Focus input when opened
  useEffect(() => {
    if (open) {
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        returnFocusRef.current = document.activeElement;
      }
      setQuery('');
      setResults([]);
      setThreadHits([]);
      setThreadNote(null);
      // the thread list is re-read per opening, so a thread renamed since last time is found
      threadIndexRef.current = null;
      setSelectedIdx(0);
      // MICRO-10 08 — the search box opens out of its icon (no-op under reduced motion), then takes focus.
      setTimeout(() => { searchGrow(inputRef.current); inputRef.current?.focus() }, 50);
    } else if (returnFocusRef.current) {
      const el = returnFocusRef.current;
      returnFocusRef.current = null;
      if (el.isConnected) el.focus();
    }
  }, [open]);

  // PARITY-15A PHASE 1 — past Ask threads. Title list first (substring, instant once read),
  // then the full-text index across every message. Both routes are business-scoped server-side.
  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) { setThreadHits([]); setThreadNote(null); return; }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        if (threadIndexRef.current === null) {
          const h = await fetch('/api/aria/ask/history');
          if (!h.ok) throw new Error('history ' + h.status);
          const d = await h.json() as { conversations?: PaletteThreadSource[] };
          threadIndexRef.current = d.conversations ?? [];
        }
        const titleHits = matchThreadTitles(threadIndexRef.current, q);
        if (!cancelled) setThreadHits(mergeThreadHits(titleHits, []));
        const s = await fetch('/api/aria/ask/search?q=' + encodeURIComponent(q));
        if (!s.ok) throw new Error('search ' + s.status);
        const sd = await s.json() as { results?: Array<PaletteThreadSource & { snippet?: string | null }> };
        if (!cancelled) { setThreadHits(mergeThreadHits(titleHits, sd.results ?? [])); setThreadNote(null); }
      } catch {
        // A failed read says so; it never renders as "no matching threads".
        if (!cancelled) setThreadNote('Past threads could not be searched just now.');
      }
    }, 220);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query, open]);

  // Close on route change
  useEffect(() => { setOpen(false); }, [pathname]);

  const search = useCallback(async (q: string) => {
    if (!q.trim()) { setResults([]); return; }

    // Always show nav results immediately
    const navResults = searchNav(q, pathname);

    // Check if it's a question (call API) vs just navigation
    const isQuestion = /\b(how|what|why|which|show|tell|compare|analyse|analyze|is|are|do|did|can|will|who|when)\b/i.test(q) || q.includes('?');

    if (!isQuestion) {
      setResults(navResults);
      return;
    }

    setResults(navResults); // show nav first while loading
    if (!business?.id) return;

    setLoading(true);
    try {
      const res = await fetch('/api/aria/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ business_id: business.id, query: q, page: pathname }),
      });
      if (res.ok) {
        const d = await res.json();
        if (d.type === 'answer' && d.results?.[0]?.text) {
          setResults([{ type: 'answer', text: d.results[0].text }, ...navResults.slice(0, 3)]);
        } else if (d.type === 'action' && d.results?.length > 0) {
          const actions: ActionResult[] = d.results.map((r: { label: string; href: string; description: string }) => ({
            type: 'action' as const, label: r.label, href: r.href, description: r.description,
          }));
          setResults([...actions, ...navResults.slice(0, 2)]);
        } else {
          setResults(navResults);
        }
      }
    } catch { setResults(navResults); }
    setLoading(false);
  }, [business?.id, pathname]);

  // PARITY-15A — a new query starts the highlight at the top of the new list
  useEffect(() => { setSelectedIdx(0); }, [query]);

  // Debounced search
  useEffect(() => {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => search(query), 300);
    return () => clearTimeout(debounceRef.current);
  }, [query, search]);

  // PARITY-15A — from the Ask surface itself a thread link needs a full load: the surface restores
  // `?c=` once, on mount, so a client push would change the URL and nothing on screen.
  function go(href: string) {
    if (needsFullLoad(pathname, href)) window.location.assign(href);
    else router.push(href);
    setOpen(false);
  }

  function handleSelect(result: Result) {
    if (result.type === 'answer') return; // don't navigate on answer
    if (result.type === 'sheet') {
      setOpen(false);
      window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT));
      return;
    }
    go((result as NavResult | ActionResult | ThreadResult | AskResult).href);
  }

  // PARITY-15A — the list the owner actually sees and arrows through: Aria's quick answer, then
  // matching past threads, then pages/actions, then "Ask Aria this" in a new thread.
  // FIX-ROUND-5 P6 (phone audit 4, T7) — pages/actions now come BEFORE past threads: threads load
  // late and jumped to the top, pre-selected, so Enter opened an old (stale) answer instead of the
  // page the owner typed. Threads still show, just after the page matches.
  const threadRows: ThreadResult[] = threadHits.flatMap(h => {
    const href = threadHref(h.id);
    return href ? [{ type: 'thread' as const, id: h.id, label: h.title, href, description: h.detail, pinned: h.pinned }] : [];
  });
  const askTarget = askHref(query);
  const askRow: AskResult[] = askTarget
    ? [{ type: 'ask', label: `Ask Aria: “${query.trim()}”`, href: askTarget, description: 'Start a new thread with this question' }]
    : [];
  const sheetRow: SheetResult[] = /^(\?|key|short)/i.test(query.trim())
    ? [{ type: 'sheet', label: 'Keyboard shortcuts', description: 'Every shortcut in the dashboard and Ask Aria' }]
    : [];
  const items: Result[] = [
    ...results.filter(r => r.type === 'answer'),
    ...results.filter(r => r.type !== 'answer'),
    ...threadRows,
    ...sheetRow,
    ...askRow,
  ];

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIdx(i => Math.min(i + 1, items.length - 1)); }
    if (e.key === 'ArrowUp')   { e.preventDefault(); setSelectedIdx(i => Math.max(i - 1, 0)); }
    if (e.key === 'Enter') {
      const r = items[selectedIdx];
      if (r) handleSelect(r);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[999] flex items-start justify-center pt-[15vh]"
      style={{ backdropFilter: 'blur(8px)', background: 'rgba(0,0,0,0.75)' }}
      onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}
    >
      <div className="w-full max-w-xl mx-4 rounded-2xl overflow-hidden shadow-2xl"
        role="dialog" aria-modal="true" aria-label="Search Aria, pages and past threads"
        style={{ background: '#13131a', border: '1px solid rgba(255,255,255,0.1)', colorScheme: 'dark', isolation: 'isolate' }}>

        {/* Input */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-[rgba(255,255,255,0.07)]">
          <span className="text-[#1D9E75] text-lg flex-shrink-0">✦</span>
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask Aria anything…"
            className="flex-1 bg-transparent text-white text-base outline-none placeholder:text-[rgba(255,255,255,0.5)]"
            role="combobox"
            aria-label="Search pages, past threads, or ask Aria"
            aria-expanded={items.length > 0}
            aria-controls="aria-cmd-list"
            aria-autocomplete="list"
            aria-activedescendant={items[selectedIdx] ? `aria-cmd-opt-${selectedIdx}` : undefined}
          />
          {loading && (
            <div className="flex gap-1">
              {[0,1,2].map(i => (
                <div key={i} className="w-1.5 h-1.5 rounded-full bg-[#1D9E75]"
                  style={{ animation: `ariapulse 1.4s ease-in-out ${i*0.2}s infinite` }} />
              ))}
            </div>
          )}
          <kbd className="text-[10px] text-[rgba(255,255,255,0.5)] border border-[rgba(255,255,255,0.1)] rounded px-1.5 py-0.5 flex-shrink-0 hidden sm:inline">ESC</kbd>
          {/* PARITY-15A — a phone has no Escape key */}
          <button onClick={() => setOpen(false)} aria-label="Close search"
            className="sm:hidden text-[rgba(255,255,255,0.5)] text-sm px-2 py-1 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7FB897]">✕</button>
        </div>

        {/* PARITY-15A PHASE 3 — screen readers hear the result count and loading state */}
        <div className="sr-only" role="status" aria-live="polite">
          {loading ? 'Aria is thinking…' : query.trim() ? `${items.length} result${items.length === 1 ? '' : 's'}` : ''}
        </div>
        {threadNote && (
          <p className="px-5 pt-3 text-[11px] text-[#F59E0B]" role="status">{threadNote}</p>
        )}

        {/* Quick actions (no query) */}
        {!query && (
          <div className="p-3">
            <p className="text-[10px] font-semibold text-[rgba(255,255,255,0.5)] uppercase tracking-wider px-2 mb-2">Quick actions</p>
            <div className="space-y-0.5">
              {QUICK_ACTIONS.map(a => (
                <button key={a.label} onClick={() => setQuery(a.label)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left hover:bg-[rgba(255,255,255,0.05)] transition-colors group focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7FB897]">
                  <span className="text-base">{a.icon}</span>
                  <span className="text-sm text-[rgba(255,255,255,0.6)] group-hover:text-white transition-colors">{a.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Results */}
        {items.length > 0 && (
          <div className="p-3 space-y-0.5 max-h-80 overflow-y-auto" id="aria-cmd-list" role="listbox" aria-label="Results">
            {items.map((r, i) => {
              const isSelected = i === selectedIdx;
              if (r.type === 'answer') {
                // PARITY-15A — "Continue" carries the question into a real Ask thread (the main
                // brain, `?q=`), instead of dropping the owner on a blank composer.
                const cont = askHref(query) ?? '/dashboard/ask-aria';
                return (
                  <div key={i} id={`aria-cmd-opt-${i}`} role="option" aria-selected={isSelected} className="px-3 py-3 rounded-xl"
                    style={{ background: 'rgba(29,158,117,0.08)', border: '1px solid rgba(29,158,117,0.15)' }}>
                    <p className="text-[10px] font-semibold text-[#1D9E75] uppercase tracking-wider mb-1.5">✦ Aria</p>
                    <p className="text-sm text-[rgba(255,255,255,0.75)] leading-relaxed">{r.text}</p>
                    <a href={cont} onClick={e => { e.preventDefault(); go(cont); }}
                      className="text-[11px] text-[#1D9E75] hover:text-[#8ff1c9] mt-2 inline-block transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7FB897]">
                      Continue in Ask Aria →
                    </a>
                  </div>
                );
              }
              const label = (r as NavResult | ActionResult | ThreadResult | AskResult | SheetResult).label;
              const href  = r.type === 'sheet' ? '' : (r as NavResult | ActionResult | ThreadResult | AskResult).href;
              const desc  = (r as NavResult | ActionResult | ThreadResult | AskResult | SheetResult).description;
              const icon  = r.type === 'nav' ? (r as NavResult).icon
                : r.type === 'thread' ? ((r as ThreadResult).pinned ? '📌' : '💬')
                : r.type === 'ask' ? '✦'
                : r.type === 'sheet' ? '⌨' : '→';
              // threads show where they matched, not a URL full of a UUID
              const sub = r.type === 'thread' ? `Past thread · ${desc}`
                : r.type === 'ask' || r.type === 'sheet' ? desc
                : `${desc} · ${href}`;
              return (
                <button key={i} id={`aria-cmd-opt-${i}`} role="option" aria-selected={isSelected} onClick={() => handleSelect(r)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7FB897] ${isSelected ? 'bg-[rgba(255,255,255,0.08)]' : 'hover:bg-[rgba(255,255,255,0.04)]'}`}>
                  <span className="text-base flex-shrink-0" aria-hidden="true">{icon}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white truncate">{label}</p>
                    <p className="text-[11px] text-[rgba(255,255,255,0.55)] truncate">{sub}</p>
                  </div>
                  {isSelected && <kbd className="text-[10px] text-[rgba(255,255,255,0.5)] border border-[rgba(255,255,255,0.1)] rounded px-1.5 py-0.5 flex-shrink-0">↵</kbd>}
                </button>
              );
            })}
          </div>
        )}

        <div className="px-5 py-2.5 border-t border-[rgba(255,255,255,0.05)] flex items-center gap-4">
          <span className="text-[10px] text-[rgba(255,255,255,0.5)]">↑↓ navigate · ↵ select · ESC close · ? shortcuts</span>
        </div>
      </div>
      <style jsx global>{`
        @keyframes ariapulse {
          0%, 60%, 100% { opacity: 0.3; transform: scale(0.8); }
          30% { opacity: 1; transform: scale(1); }
        }
      `}</style>
    </div>
  );
}
