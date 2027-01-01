'use client'
import Link from 'next/link'
import { askAboutHref, askAboutLineHref, type AboutType } from '@/lib/aria/ask/about-link'

/**
 * PARITY-10 (L4 / M55) — "Ask Aria about this" on a record. A structured context envelope, never a
 * screenshot: the link carries the record's TYPE and ID (and a display label), Ask Aria puts it in the
 * composer as an @-mention chip, and the turn re-reads the record by id AND business id
 * (src/lib/aria/mentions.ts). Nothing is sent until the owner sends it.
 *
 * MS-BRAND — also on products, customers, suppliers and sales. A sale, and a customer from the marketing list, are read
 * by ask/page-block.ts, which already did so for the floating Ask. A report line with no record behind it (a day, a total)
 * is only named: the words go in the box and the figures are read again when the question is sent.
 */
export type AskAboutType = AboutType
export { askAboutHref, askAboutLineHref }

export function AskAboutLink({ type, id, label, compact = false }: { type: AskAboutType; id: string; label: string; /** Sits in a row of small buttons. */ compact?: boolean }) {
  return (
    <Link href={askAboutHref(type, id, label)} aria-label={'Ask Aria about ' + label} data-ask-about={type}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44, padding: '0 14px', borderRadius: 10, border: '1px solid var(--team-line, rgba(127,184,151,0.35))', color: 'var(--team-accent, #7FB897)', fontSize: 13, fontWeight: 600, textDecoration: 'none', whiteSpace: 'nowrap' }}>
      {compact ? '✦ Ask Aria' : '✦ Ask Aria about this'}
    </Link>
  )
}
