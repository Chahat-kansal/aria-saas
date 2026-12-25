'use client'
/** TEAM-7 — the menu that opens where you press: right click, or press and hold on a phone. Every item is in sight at once, so choosing one is the second click. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export interface GridItem { /** The contract's name for it. */ id: string; label: ReactNode; run?: () => void; href?: string; /** Why it cannot be done now, said under it. */ no?: string | null; /** A small line above it. */ gap?: boolean; /** The key that does the same. */ key?: string }
export default function GridMenu({ kind, title, x, y, items, onClose }: { kind: 'shift' | 'empty' | 'person'; title: string; x: number; y: number; items: GridItem[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), [pos, setPos] = useState<{ left: number; top: number } | null>(null), born = useRef(0)
  useLayoutEffect(() => { const b = box.current!.getBoundingClientRect(); setPos({ left: Math.max(8, Math.min(window.innerWidth - b.width - 8, x + 2)), top: Math.max(8, Math.min(window.innerHeight - b.height - 8, y + 2)) }) }, [x, y, items.length])
  useEffect(() => {
    born.current = Date.now(); const back = document.activeElement as HTMLElement | null; box.current?.focus({ preventScroll: true })
    const k = (e: KeyboardEvent) => { const all = [...(box.current?.querySelectorAll<HTMLElement>('button:not([disabled]),a') ?? [])], i = all.indexOf(document.activeElement as HTMLElement)
      if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); onClose() } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + all.length) % all.length]?.focus() } }
    window.addEventListener('keydown', k, true); return () => { window.removeEventListener('keydown', k, true); back?.focus?.({ preventScroll: true }) }
  }, [onClose])
  // Opened by a finger that is still down: lifting it must not press what is underneath. A mouse is not held, so it can click at once.
  const late = () => !window.matchMedia('(pointer: coarse)').matches || Date.now() - born.current > 160
  return <><div aria-hidden onPointerDown={() => { if (late()) onClose() }} onContextMenu={e => { e.preventDefault(); onClose() }} style={{ position: 'fixed', inset: 0, zIndex: 1170 }} />
    <div ref={box} role="menu" aria-label={title} tabIndex={-1} data-testid="roster-menu" data-for={kind} onContextMenu={e => e.preventDefault()} style={{ position: 'fixed', left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden', zIndex: 1180, width: 236, maxHeight: 'calc(100dvh - 16px)', overflowY: 'auto', background: 'var(--team-card, #16211b)', color: 'var(--text-primary, #E8EDE7)', border: '1px solid var(--team-accent, #7FB897)', borderRadius: 10, padding: 4, boxShadow: '0 14px 40px var(--team-shade, rgba(0,0,0,.55))', outline: 'none', userSelect: 'none' }}>
      <style>{'.gm{display:flex;width:100%;box-sizing:border-box;align-items:center;justify-content:space-between;gap:10px;min-height:30px!important;padding:3px 10px;border:none;border-radius:6px;background:none;color:inherit;font:inherit;font-size:14px;line-height:1.25;text-align:left;text-decoration:none;cursor:pointer}.gm:hover:not(:disabled),.gm:focus-visible{background:var(--team-accent-soft, rgba(127,184,151,.2));outline:none}.gm:disabled{cursor:default;color:var(--text-secondary, #A8B5A8)}.gm small{display:block;font-size:12.5px;color:var(--team-warn, #F2C078)}.gm kbd{font:inherit;font-size:12px;color:var(--text-secondary, #A8B5A8)}@media (pointer:coarse){.gm{min-height:44px!important}.gm kbd{display:none}}'}</style>
      <p style={{ margin: 0, padding: '4px 10px', fontSize: 12.5, color: 'var(--text-secondary, #A8B5A8)' }}>{title}</p>
      {items.map(i => { const line = i.gap ? { borderTop: '1px solid var(--team-line, rgba(232,237,231,.14))', borderRadius: 0 } : undefined, body = <><span>{i.label}{i.no && <small>{i.no}</small>}</span>{i.key && <kbd aria-hidden>{i.key}</kbd>}</>
        return i.href && !i.no ? <a key={i.id} role="menuitem" data-testid="roster-menu-item" data-action={i.id} className="gm m-tap-ok" style={line} href={i.href} onClick={onClose}>{body}</a>
          : <button key={i.id} type="button" role="menuitem" data-testid="roster-menu-item" data-action={i.id} disabled={!!i.no} className="gm m-tap-ok" style={line} onClick={() => { if (!late()) return; onClose(); i.run?.() }}>{body}</button> })}
    </div></>
}
