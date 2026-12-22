'use client'
import LineIcon from '@/components/ui/LineIcon'
import { createPortal } from 'react-dom'
import { useState } from 'react'
import { recipesFor } from '@/lib/sharing/recipes'
import { velocityTilt, originPop } from '@/components/motion/enhancers'

/**
 * PARITY-9 P3 (C15) — the starter-recipes gallery in Ask. Aria-made questions, the same for every
 * business, no other venue's data. Tapping one puts it in the box for the owner to read, edit and send —
 * nothing runs on its own. Mobile-first: 44px rows, bottom sheet.
 */
export function RecipesSheet({ onPick, industry = null }: { onPick: (prompt: string) => void; industry?: string | null }) {
  const [open, setOpen] = useState(false)
  const recipes = recipesFor(industry)
  return (
    <>
      <button type="button" aria-label="Recipes — ready-made questions" title="Recipes — ready-made questions" aria-haspopup="dialog" onClick={() => setOpen(true)}><LineIcon name="spark" /></button>
      {/* Portalled to <body>: the Ask header styles every `.th .r button` as a 32px circle, and the sheet
          must not inherit that (or a transformed ancestor's containing block). */}
      {open && createPortal(
        <div role="dialog" aria-modal="true" aria-label="Recipes" onClick={e => { if (e.target === e.currentTarget) setOpen(false) }}
          style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(16,24,40,0.35)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <div ref={originPop} style={{ width: '100%', maxWidth: 520, maxHeight: '85vh', overflowY: 'auto', background: 'var(--ax-c-panel,#fff)', color: 'var(--ax-c-ink,#101828)', borderRadius: '18px 18px 0 0', padding: '16px 16px 24px', fontFamily: 'Inter, system-ui, sans-serif', textAlign: 'left' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0, fontSize: 17, color: 'var(--ax-c-green,#2D5240)', fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic' }}>Recipes</h2>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} style={{ minWidth: 44, minHeight: 44, background: 'transparent', border: 'none', fontSize: 16, cursor: 'pointer', color: 'var(--ax-c-ink,#101828)' }}>✕</button>
            </div>
            <p style={{ fontSize: 13, color: '#475467', margin: '4px 0 12px' }}>Ready-made questions from Aria. Tap one to put it in the box — change anything before you send.</p>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {recipes.map(r => (
                <li key={r.id}>
                  <button type="button" ref={velocityTilt} onClick={() => { onPick(r.prompt); setOpen(false) }}
                    style={{ width: '100%', minHeight: 44, textAlign: 'left', padding: '10px 12px', borderRadius: 12, border: '1px solid var(--ax-c-line,rgba(16,24,40,0.12))', background: 'var(--ax-c-panel,#fff)', cursor: 'pointer', color: 'var(--ax-c-ink,#101828)' }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{r.title}</div>
                    <div style={{ fontSize: 12, color: '#475467', marginTop: 2 }}>{r.blurb}</div>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      , document.body)}
    </>
  )
}
