'use client'
import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * GAPS-1 (B8) — THE ASK HEADER'S MENUS, AS A SHEET.
 *
 * On a phone `.th .r` scrolls sideways (overflow-x:auto), and a scroll container clips anything
 * positioned inside it: Export and Voice settings opened a menu nobody could see or tap. Share and
 * Recipes already portal to <body>; this is that same bottom sheet, once, for the menus that did not.
 */
export default function AskSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="ax-sheet" role="dialog" aria-modal="true" aria-label={title}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="ax-sheet-card">
        <div className="ax-sheet-h">
          <h2>{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        {children}
      </div>
    </div>, document.body)
}
