'use client'
import Link from 'next/link'

/**
 * PARITY-10 (L4 / M55) — "Ask Aria about this" on a record. A structured context envelope, never a
 * screenshot: the link carries the record's TYPE and ID (and a display label), Ask Aria puts it in the
 * composer as an @-mention chip, and the turn re-reads the record by id AND business id
 * (src/lib/aria/mentions.ts). Nothing is sent until the owner sends it.
 */
export function askAboutHref(type: 'product' | 'staff' | 'supplier' | 'customer', id: string, label: string): string {
  return '/dashboard/ask-aria?about=' + encodeURIComponent(type + ':' + id) + '&label=' + encodeURIComponent(label.slice(0, 60))
}

export function AskAboutLink({ type, id, label }: { type: 'product' | 'staff' | 'supplier' | 'customer'; id: string; label: string }) {
  return (
    <Link href={askAboutHref(type, id, label)} aria-label={'Ask Aria about ' + label}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44, padding: '0 14px', borderRadius: 10, border: '1px solid var(--team-line, rgba(127,184,151,0.35))', color: 'var(--team-accent, #7FB897)', fontSize: 13, fontWeight: 600, textDecoration: 'none' }}>
      ✦ Ask Aria about this
    </Link>
  )
}
