'use client'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ThemeKey } from '@/lib/ui/page-theme'
import { relight, type Ink } from '@/lib/canopy/relight'

/** CANOPY-OS-1 — one of Aria's pages inside a window. Its own menus are folded away (the window's menu button brings them back), because the dock and search do that job here. */
const FOLD = `html[data-canopy="1"] :is(.pos-sidebar-wrapper, .pos-mobile-topbar, .aria-skip, .aria-shell > .flex-shrink-0:first-of-type, .aria-shell > div:has(> aside), .aria-shell > div:has(> nav), .aria-shell header.md\\:hidden, .aria-shell > .flex-1 > .md\\:hidden, [data-canopy-hide], .aria-fab-talk, .aria-fab-brain, .ask-aria-fab, .pos-mobile-banner) { display:none !important; }
html[data-canopy], html[data-canopy] * { scrollbar-width:thin; scrollbar-color:rgba(140,150,190,.45) transparent; } @media (pointer:coarse) { html[data-canopy], html[data-canopy] * { scrollbar-width:none; } }`

const pick = (v: string | null, none: 'light' | 'dark') => (v === 'light' || v === 'dark' ? v : none)
/** The Till's few colours that are written straight into it. Plain rules, because nothing may run beside a sale. */
const TILL = (c: string, m: (p: number) => string) => `html[data-theme="light"] .pos-shell:not(:has(.till-next)) :is(.charge-btn, .pos-term-scango):not(#_) { background:${c} !important; color:#fff !important; border-color:transparent !important; box-shadow:0 6px 18px ${m(26)} !important; }
html[data-theme="light"] .pos-shell:not(:has(.till-next)) [style*="rgb(58, 74, 62)"]:not(#_) { background:linear-gradient(135deg, ${m(20)}, ${m(38)} 50%, ${m(20)}) !important; color:${c} !important; }
html[data-theme="light"] .pos-shell:not(:has(.till-next)) :is(.qty-control, .qty-control *):not(#_) { background:${m(9)} !important; color:#1b1830 !important; } html[data-theme="light"] .pos-shell:not(:has(.till-next)) .qty-control *:not(#_) { background:transparent !important; }
html[data-theme="light"] .pos-shell:not(:has(.till-next)) .totals-grand:not(#_) { background:${m(7)} !important; border-color:${m(18)} !important; }`
/** Aria's own light mode, with the look's accent in place of its blue. */
const lightFor = ({ accent: c, base }: Ink) => { const m = (p: number) => `color-mix(in srgb, ${c} ${p}%, transparent)`; return `html[data-theme="light"]:not([data-shop]), html[data-theme="light"]:not([data-shop]) :is(body, .pos-shell, [data-pos-theme]) { ${['--violet', '--violet-600', '--violet-700', '--text-violet', '--text-cyan', '--cyan', '--info', '--terminal-sage', '--terminal-sage-bright', '--green', '--pos-accent', '--pos-teal'].map(v => `${v}:${c} !important`).join('; ')}; --bg-base:${base} !important; --violet-dim:${m(10)} !important; --violet-soft:${m(6)} !important; --violet-glow:${m(18)} !important; --cyan-glow:${m(16)} !important; --border-violet:${m(38)} !important; --info-bg:${m(8)} !important; --terminal-sage-rim:${m(18)} !important; --terminal-sage-glow:${m(14)} !important; --gradient-aria:linear-gradient(135deg, ${c}, ${c}) !important; }
${TILL(c, m)}` }

export default memo(function Frame({ route, title, menu, held, light, scale, onFocus, onFind, onOpen }: { route: string; title: string; menu: boolean; held: boolean; /** The light design's colours, for pages that are light with it. Null: pages keep Aria's. */ light: Ink | null; /** Below 1 the page is given a bigger screen and drawn smaller, so more of it fits. */ scale: number; onFocus: () => void; onFind: () => void; onOpen: (route: string, name: string) => void }) {
  const ref = useRef<HTMLIFrameElement>(null), [ready, setReady] = useState(false), [shown, setShown] = useState(false), [turn, setTurn] = useState(0), on = useRef({ onFocus, onFind, onOpen }); on.current = { onFocus, onFind, onOpen }
  const lightNow = useRef(light); lightNow.current = light
  const showMenu = useRef(menu); showMenu.current = menu
  /** Only the page's own menus are folded away. Its colours are Aria's: light with the light design (founder, 2 Jan 2027), the owner's setting otherwise. */
  const dress = (h: HTMLElement) => { h.dataset.canopy = showMenu.current ? '0' : '1' }
  useEffect(() => { const h = ref.current?.contentDocument?.documentElement; if (h) dress(h) }, [menu])
  // Canopy changed its look while this page was open: light with the light design, back to the owner's own choice with the others.
  const wear = (d: Document, w: Window) => { let s = d.getElementById('canopy-light'); if (!s) { s = d.createElement('style'); s.id = 'canopy-light'; d.head.append(s) } s.textContent = light ? lightFor(light) : ''; const k: ThemeKey = w.location.pathname.startsWith('/pos') ? 'pos_theme' : 'aria-theme', t = light ? pick(localStorage.getItem('canopy.' + k), 'light') : pick(localStorage.getItem(k), 'dark'); if (d.documentElement.getAttribute('data-theme') !== t) d.documentElement.setAttribute('data-theme', t); return light ? relight(d, light) : undefined }
  const wearing = useRef(wear); wearing.current = wear
  useLayoutEffect(() => { const d = ref.current?.contentDocument, w = ref.current?.contentWindow; if (ready && d && w) return wearing.current(d, w) }, [light, ready, turn])
  // Light or dark picked in POS settings: an open Till follows at once, as it would after a reload.
  useEffect(() => {
    const follow = (e: StorageEvent) => { const w = ref.current?.contentWindow; if ((e.key === 'pos_theme' || e.key === 'canopy.pos_theme') && (e.key === 'pos_theme') === !lightNow.current && w?.location.pathname.startsWith('/pos')) w.document.documentElement.setAttribute('data-theme', e.newValue === 'light' ? 'light' : 'dark') }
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
    setReady(true); setTurn(n => n + 1) // a page that loaded itself again is dressed again
  }
  // A page that has only drawn its own empty ground is not open yet. Until something can be read on it, this says so; never longer than 20 seconds.
  useEffect(() => {
    if (!ready || shown) return
    const t0 = Date.now(), t = setInterval(() => { const b = ref.current?.contentDocument?.body; if (!b || (b.innerText ?? '').trim().length > 30 || Date.now() - t0 > 20000) setShown(true) }, 120)
    return () => clearInterval(t)
  }, [ready, shown])
  return <>
    {!shown && <div className="os-wait" role="status"><span>Opening {title}</span></div>}
    <iframe ref={ref} src={route} title={title} onLoad={loaded} className={shown ? 'on' : ''} style={{ ...(held ? { pointerEvents: 'none' } : null), ...(scale < 1 ? { width: `${100 / scale}%`, height: `${100 / scale}%`, transform: `scale(${scale})`, transformOrigin: '0 0', willChange: 'transform' /* without it the page's see-through cards are painted twice */ } : null) }} allow="camera; microphone; clipboard-write; fullscreen" />
  </>
})
