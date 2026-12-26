'use client'
import { memo, useEffect, useRef, useState } from 'react'

/** CANOPY-OS-1 — one of Aria's pages inside a window. Its own menus are folded away (the window's menu button brings them back), because the dock and search do that job here. */
const FOLD = `html[data-canopy="1"] :is(.pos-sidebar-wrapper, .pos-mobile-topbar, .aria-skip, .aria-shell > .flex-shrink-0:first-of-type, .aria-shell > div:has(> aside), .aria-shell > div:has(> nav), .aria-shell header.md\\:hidden, .aria-shell > .flex-1 > .md\\:hidden, [data-canopy-hide], .aria-fab-talk, .aria-fab-brain, .ask-aria-fab, .pos-mobile-banner) { display:none !important; }
html[data-canopy] { scrollbar-width:thin; scrollbar-color:rgba(140,150,190,.5) transparent; }
html[data-canopy-tone="dark"], html[data-canopy-tone="dark"] :is(body, .pos-shell, [data-pos-theme], .aria-shell) { --bg-base:#121930 !important; --bg-canvas:#121930 !important; --bg-surface:#1a2240 !important; --bg-card:#1a2240 !important; --bg-elevated:#222b4c !important; --bg-overlay:#222b4c !important; --bg-input:#0f1529 !important; --bg-hover:#27315a !important; --bg-active:#2f3a68 !important; --border-subtle:#263055 !important; --border-default:#33406e !important; --border-strong:#4a5990 !important; --divider:#263055 !important; --violet:#6f5be8 !important; --border-violet:rgba(143,123,255,.45) !important; --terminal-bg-canvas:#121930 !important; --terminal-bg-aurora:#141c36 !important; --terminal-bg-surface:#1a2240 !important; --terminal-bg-elevated:#222b4c !important; --terminal-bg-elevated-2:#2a3459 !important; --terminal-glass-1:rgba(34,43,76,.75) !important; --terminal-glass-2:rgba(24,31,58,.9) !important; --terminal-glass-3:rgba(20,27,52,.95) !important; --terminal-sage:#5fe0d0 !important; --terminal-sage-bright:#7eeadc !important; --terminal-sage-glow:rgba(95,224,208,.3) !important; --terminal-sage-rim:rgba(140,160,230,.24) !important; }
html[data-canopy-tone="dark"] :is(body, .pos-shell, .aria-shell, [class*="bg-[#0f0f13]"], [class*="bg-[#0a0a0a]"]) { background:#121930 !important; } html[data-canopy-tone="dark"] [class*="bg-[#13131a]"] { background:#1a2240 !important; } html[data-canopy-tone="dark"] .pos-term-scango { background:#2a3459 !important; border-color:rgba(140,160,230,.35) !important; color:#eef1fb !important; }`

export default memo(function Frame({ route, title, tone, menu, held, onFocus, onFind, onOpen }: { route: string; title: string; tone: 'dark' | 'light'; menu: boolean; held: boolean; onFocus: () => void; onFind: () => void; onOpen: (route: string, name: string) => void }) {
  const ref = useRef<HTMLIFrameElement>(null), [ready, setReady] = useState(false), on = useRef({ onFocus, onFind, onOpen }); on.current = { onFocus, onFind, onOpen }
  const showMenu = useRef(menu); showMenu.current = menu
  const toneNow = useRef(tone); toneNow.current = tone
  /** The page wears the desktop's own light or dark while it is in a window. Its saved setting is left alone. */
  const dress = (h: HTMLElement) => { h.dataset.canopy = showMenu.current ? '0' : '1'; h.dataset.canopyTone = toneNow.current; h.dataset.theme = toneNow.current; h.toggleAttribute('data-ax-dark', toneNow.current === 'dark') }
  useEffect(() => { const h = ref.current?.contentDocument?.documentElement; if (h) dress(h) }, [menu, tone])
  function loaded() {
    const doc = ref.current?.contentDocument, win = ref.current?.contentWindow
    if (!doc || !win) { setReady(true); return }
    if (win.location.pathname.startsWith('/canopy')) { win.location.replace(route); return } // never the desktop inside itself
    const s = doc.createElement('style'); s.textContent = FOLD; doc.head.append(s)
    dress(doc.documentElement)
    doc.addEventListener('pointerdown', () => on.current.onFocus(), true)
    doc.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); e.stopPropagation(); on.current.onFind() } }, true)
    // A link that asks for a new tab gets a window of its own. Links to other sites still go to the browser.
    doc.addEventListener('click', e => {
      const a = (e.target as Element | null)?.closest?.('a[target="_blank"]') as HTMLAnchorElement | null
      if (!a || e.defaultPrevented || a.hasAttribute('download')) return
      const u = new URL(a.href, win.location.href)
      if (u.origin === win.location.origin && /^\/(dashboard|pos|inventory)(\/|$)/.test(u.pathname)) { e.preventDefault(); on.current.onOpen(u.pathname + u.search, a.textContent?.trim().slice(0, 40) || 'Aria') }
    }, true)
    setReady(true)
  }
  return <>
    {!ready && <div className="os-wait" role="status"><span className="os-sr">Opening {title}</span></div>}
    <iframe ref={ref} src={route} title={title} onLoad={loaded} className={ready ? 'on' : ''} style={held ? { pointerEvents: 'none' } : undefined} allow="camera; microphone; clipboard-write; fullscreen" />
  </>
})
