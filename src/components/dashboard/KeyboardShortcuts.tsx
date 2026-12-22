'use client';
import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import {
  SHORTCUTS, SHORTCUT_ROUTES, SHORTCUT_TARGETS, matchShortcut, type ShortcutAction,
} from '@/lib/ui/shortcuts';
import { OPEN_SHORTCUTS_EVENT } from '@/components/aria/AriaCommandBar';
import { readMotionPref, writeMotionPref } from '@/lib/ui/motion-pref';

/**
 * PARITY-15A PHASE 2 — `?` opens the shortcut sheet, and every key it lists works.
 *
 * Mounted once by DashboardShell, so it covers the dashboard and the Ask surface. The keys it lists
 * come from `SHORTCUTS` (src/lib/ui/shortcuts.ts); the ones it handles itself go through
 * `matchShortcut`, and `run()` below has a branch for every `ShortcutAction` — the test checks both.
 *
 * Phones: there is no `?` key on a touch keyboard outside a text box, so the sheet can also be
 * opened from the ⌘K palette (type "shortcuts") via the `aria:open-shortcuts` event.
 */

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

export function KeyboardShortcuts() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const pendingG = useRef(false);
  const gTimer = useRef<ReturnType<typeof setTimeout>>();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  // PARITY-15A PHASE 3 — the reduce-motion switch lives with the other "how the app behaves" keys
  const [reduced, setReduced] = useState(false);
  useEffect(() => { if (open) setReduced(readMotionPref()); }, [open]);

  const go = useCallback((href: string) => {
    // the Ask surface restores state on mount only; a same-page push would change nothing visible
    if ((pathname ?? '').startsWith('/dashboard/ask-aria') && href.startsWith('/dashboard/ask-aria')) {
      window.location.assign(href);
    } else {
      router.push(href);
    }
  }, [pathname, router]);

  /** Returns true when the key was acted on (so the caller prevents the browser default). */
  const run = useCallback((action: ShortcutAction): boolean => {
    switch (action) {
      case 'open-sheet':
        setOpen(true);
        return true;
      case 'new-chat': {
        const btn = document.querySelector<HTMLElement>(SHORTCUT_TARGETS.newChat);
        if (btn) { btn.click(); setTimeout(() => document.querySelector<HTMLElement>(SHORTCUT_TARGETS.composer)?.focus(), 60); }
        else go('/dashboard/ask-aria');
        return true;
      }
      case 'focus-composer': {
        const box = document.querySelector<HTMLElement>(SHORTCUT_TARGETS.composer);
        if (!box) return false;            // not on Ask: leave `/` to the browser
        box.focus();
        return true;
      }
      case 'go-dashboard': go(SHORTCUT_ROUTES['go-dashboard']); return true;
      case 'go-ask':       go(SHORTCUT_ROUTES['go-ask']);       return true;
      case 'go-usage':     go(SHORTCUT_ROUTES['go-usage']);     return true;
    }
  }, [go]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (open) {
        if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
        return;
      }
      const m = matchShortcut(
        { key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, typing: isTyping(e.target) },
        { pendingG: pendingG.current },
      );
      pendingG.current = m.pendingG;
      clearTimeout(gTimer.current);
      if (m.pendingG) gTimer.current = setTimeout(() => { pendingG.current = false; }, 1200);
      if (m.action && run(m.action)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); clearTimeout(gTimer.current); };
  }, [open, run]);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SHORTCUTS_EVENT, onOpen);
  }, []);

  // focus in on open, back to where it was on close
  useEffect(() => {
    if (open) {
      if (document.activeElement instanceof HTMLElement) returnFocusRef.current = document.activeElement;
      setTimeout(() => closeRef.current?.focus(), 30);
    } else if (returnFocusRef.current) {
      const el = returnFocusRef.current;
      returnFocusRef.current = null;
      if (el.isConnected) el.focus();
    }
  }, [open]);

  // keep Tab inside the sheet while it is open
  function trapTab(e: React.KeyboardEvent) {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const f = dialogRef.current.querySelectorAll<HTMLElement>('button, [href], input, [tabindex]:not([tabindex="-1"])');
    if (f.length === 0) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  if (!open) return null;

  const scopes: Array<'Everywhere' | 'Ask Aria'> = ['Everywhere', 'Ask Aria'];

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(6px)' }}
      onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="aria-kbd-title"
        onKeyDown={trapTab}
        className="w-full sm:max-w-lg sm:mx-4 rounded-t-2xl sm:rounded-2xl overflow-y-auto"
        style={{ background: '#13131a', border: '1px solid rgba(255,255,255,0.1)', maxHeight: '85vh', colorScheme: 'dark' }}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[rgba(255,255,255,0.07)] sticky top-0" style={{ background: '#13131a' }}>
          <h2 id="aria-kbd-title" className="text-white text-base font-semibold">Keyboard shortcuts</h2>
          <button
            ref={closeRef}
            onClick={() => setOpen(false)}
            aria-label="Close keyboard shortcuts"
            className="text-[rgba(255,255,255,0.6)] hover:text-white text-sm px-2 py-1 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7FB897]"
          >✕</button>
        </div>
        {scopes.map(scope => (
          <section key={scope} className="px-5 py-3" aria-label={scope}>
            <h3 className="text-[10px] font-semibold text-[rgba(255,255,255,0.55)] uppercase tracking-wider mb-2">{scope}</h3>
            <dl className="space-y-1.5">
              {SHORTCUTS.filter(s => s.scope === scope).map(s => (
                <div key={s.label} className="flex items-center justify-between gap-4">
                  <dt className="text-sm text-[rgba(255,255,255,0.75)]">{s.label}</dt>
                  <dd className="flex items-center gap-1 flex-shrink-0">
                    {s.keys.map((k, i) => (
                      <kbd key={i} className="text-[11px] text-white border border-[rgba(255,255,255,0.15)] rounded px-1.5 py-0.5 min-w-[22px] text-center"
                        style={{ background: 'rgba(255,255,255,0.05)' }}>{k}</kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        <section className="px-5 py-3 border-t border-[rgba(255,255,255,0.07)]" aria-label="Motion">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p id="aria-motion-label" className="text-sm text-[rgba(255,255,255,0.85)]">Reduce motion</p>
              <p className="text-[11px] text-[rgba(255,255,255,0.55)]">Stops animations and hides Aria’s 3D avatar on this device. Saves battery on a phone.</p>
            </div>
            <button
              role="switch"
              aria-checked={reduced}
              aria-labelledby="aria-motion-label"
              onClick={() => { const next = !reduced; writeMotionPref(next); setReduced(next); }}
              className="relative flex-shrink-0 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#7FB897]"
              style={{ width: 40, height: 22, background: reduced ? '#2D5240' : 'rgba(255,255,255,0.15)' }}
            >
              <span aria-hidden="true" className="absolute top-[3px] rounded-full bg-white"
                style={{ width: 16, height: 16, left: reduced ? 21 : 3 }} />
            </button>
          </div>
        </section>
        <p className="px-5 pb-4 pt-1 text-[11px] text-[rgba(255,255,255,0.55)]">
          “g d” means press g, then d. Single-key shortcuts are off while you are typing in a box.
        </p>
      </div>
    </div>
  );
}
