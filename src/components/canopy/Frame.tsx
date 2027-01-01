'use client'
import { memo, useEffect, useRef, useState } from 'react'

/** CANOPY-OS-1 — one of Aria's pages inside a window. Its own menus are folded away (the window's menu button brings them back), because the dock and search do that job here. */
const FOLD = `html[data-canopy="1"] :is(.pos-sidebar-wrapper, .pos-mobile-topbar, .aria-skip, .aria-shell > .flex-shrink-0:first-of-type, .aria-shell > div:has(> aside), .aria-shell > div:has(> nav), .aria-shell header.md\\:hidden, .aria-shell > .flex-1 > .md\\:hidden, [data-canopy-hide], .aria-fab-talk, .aria-fab-brain, .ask-aria-fab, .pos-mobile-banner) { display:none !important; }
html[data-canopy] { scrollbar-width:thin; scrollbar-color:rgba(140,150,190,.5) transparent; }`

export default memo(function Frame({ route, title, menu, held, onFocus, onFind, onOpen }: { route: string; title: string; menu: boolean; held: boolean; onFocus: () => void; onFind: () => void; onOpen: (route: string, name: string) => void }) {
  const ref = useRef<HTMLIFrameElement>(null), [ready, setReady] = useState(false), on = useRef({ onFocus, onFind, onOpen }); on.current = { onFocus, onFind, onOpen }
  const showMenu = useRef(menu); showMenu.current = menu
  /** Only the page's own menus are folded away. Its colours are Aria's and the owner's setting: a window never changes them. */
  const dress = (h: HTMLElement) => { h.dataset.canopy = showMenu.current ? '0' : '1' }
  useEffect(() => { const h = ref.current?.contentDocument?.documentElement; if (h) dress(h) }, [menu])
  // Light or dark picked in POS settings: an open Till follows at once, as it would after a reload.
  useEffect(() => {
    const follow = (e: StorageEvent) => { const w = ref.current?.contentWindow; if (e.key === 'pos_theme' && w?.location.pathname.startsWith('/pos')) w.document.documentElement.setAttribute('data-theme', e.newValue === 'light' ? 'light' : 'dark') }
    window.addEventListener('storage', follow); return () => window.removeEventListener('storage', follow)
  }, [])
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
