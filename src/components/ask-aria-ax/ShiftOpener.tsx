'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { Opener } from '@/lib/aria/opener/shift-opener'

/**
 * OTHER-AI-45 P6 — Aria speaks first: ONE ledger-backed item for this point in the venue's day, with a
 * one-tap action (runs a $0 job skill in this chat, or opens Decisions). Renders nothing when there is
 * nothing worth saying — including during service, on purpose.
 */
export default function ShiftOpener({ onAsk, disabled }: { onAsk: (prompt: string) => void; disabled?: boolean }) {
  const [opener, setOpener] = useState<Opener | null>(null)
  useEffect(() => {
    let live = true
    if (typeof fetch !== 'function') return
    fetch('/api/aria/opener')
      .then(r => (r.ok ? r.json() : null))
      .then((j: { opener?: Opener | null } | null) => { if (live) setOpener(j?.opener ?? null) })
      .catch(() => { /* no opener is the honest fallback: the welcome list below still renders */ })
    return () => { live = false }
  }, [])
  if (!opener) return null
  const body = (
    <>
      <span className="p" />
      <span>
        <span className="h">{opener.headline}</span>
        <span className="s">{opener.detail}</span>
      </span>
      <span className="arrow">{opener.action.label} →</span>
    </>
  )
  return opener.action.kind === 'link'
    ? <Link className="nt ax-opener" href={opener.action.value} style={{ minHeight: 44, textDecoration: 'none' }} aria-label={opener.headline + ' — ' + opener.action.label}>{body}</Link>
    : <button className="nt ax-opener" style={{ minHeight: 44 }} disabled={disabled} onClick={() => onAsk(opener.action.value)} aria-label={opener.headline + ' — ' + opener.action.label}>{body}</button>
}
