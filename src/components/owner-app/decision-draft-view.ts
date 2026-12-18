'use client'
import { createElement as h, useState } from 'react'
import { INK, SUBTEXT, BORDER } from '@/app/owner/theme'

// MB2 P3 — a copyable draft on a decision (e.g. a supplier dispute note). Aria never sends it; the
// owner reads it and copies it if they want to use it. A `.ts` file with createElement (not TSX) so
// a vitest render check can exercise it — the vitest config does not transform JSX.

export function DecisionDraft({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return h('div', { style: { marginTop: 20 } },
    h('div', { style: { fontSize: 12, color: SUBTEXT, marginBottom: 6 } }, label),
    h('pre', { style: { margin: 0, padding: 14, background: '#fafafa', borderRadius: 12, fontSize: 13, color: INK, lineHeight: 1.5, whiteSpace: 'pre-wrap', fontFamily: 'inherit' } }, text),
    h('button', {
      type: 'button',
      onClick: () => { void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => setCopied(false)) },
      style: { marginTop: 8, padding: '8px 14px', borderRadius: 999, border: '1px solid ' + BORDER, background: '#fff', color: INK, fontWeight: 600, fontSize: 13, cursor: 'pointer' },
    }, copied ? 'Copied' : 'Copy draft'),
  )
}
