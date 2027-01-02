'use client'
/** M28 — one line, always there: today's sales beside what is expected, the next delivery, and what needs the owner. */
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRead } from '@/lib/query/use-read'
import { deliveryWords, needsWords, salesWords, type Strip } from '@/lib/today/strip'

const url = (businessId: string) => '/api/today/strip?business_id=' + encodeURIComponent(businessId)
const quiet = 'var(--text-secondary, rgba(255,255,255,0.6))'

/** On Home. */
export function StatusStrip({ businessId }: { businessId: string }) {
  const r = useRead<Strip>(url(businessId), { what: 'today’s line', every: 5 * 60_000 }), s = r.data
  if (r.refused && !s) return null
  const sales = s && salesWords(s), needs = s && needsWords(s)
  return (
    <section aria-label="Today at a glance" aria-busy={r.loading} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 22, rowGap: 2, minHeight: 44, padding: '8px 14px', background: '#13131a', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 12, fontSize: 13, lineHeight: 1.5, color: 'var(--text-primary, #E8EDE7)' }}>
      {!s ? <span style={{ color: quiet }}>{r.error ? 'Today’s line could not be read just now.' : 'Reading today…'}</span> : <>
        {sales && <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{sales}</span>}
        <span style={{ color: quiet }}>{deliveryWords(s)}</span>
        {needs && (needs.href ? <Link href={needs.href} style={{ color: '#7FB897', fontWeight: 600, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', minHeight: 32 }}>{needs.says}</Link> : <span style={{ color: quiet }}>{needs.says}</span>)}
      </>}
    </section>
  )
}

const FIRST_MS = 8_000, EVERY_MS = 10 * 60_000, GIVE_UP_MS = 8_000
const tillUser = (): string | null => { try { const u = JSON.parse(localStorage.getItem('aria_pos_user') ?? 'null') as { id?: unknown } | null; return u?.id ? String(u.id) : null } catch { return null } }
/**
 * In the till. Its own state, so nothing in the till draws again for it. It first asks eight seconds after the till opens, gives up after
 * eight more, never retries in a hurry, and is silent when it has nothing: a sale never meets it. Words only, no link: leaving the till is a choice made elsewhere.
 */
export function TillStrip({ businessId }: { businessId: string | null }) {
  const [s, setS] = useState<Strip | null>(null)
  useEffect(() => {
    if (!businessId) return
    let live = true
    const ask = async () => {
      if (document.visibilityState === 'hidden' || navigator.onLine === false) return
      const stop = new AbortController(), t = setTimeout(() => stop.abort(), GIVE_UP_MS), who = tillUser()
      try {
        const r = await fetch(url(businessId) + '&till=1' + (who ? '&till_user=' + encodeURIComponent(who) : ''), { signal: stop.signal })
        // An old figure is not left up as if it were now, nor for the next person who signs in.
        const d = r.ok ? await r.json() as Strip : null
        if (live) setS(d && Array.isArray(d.unread) ? d : null)
      } catch { if (live) setS(null) } finally { clearTimeout(t) }
    }
    const first = setTimeout(() => void ask(), FIRST_MS), again = setInterval(() => void ask(), EVERY_MS)
    return () => { live = false; clearTimeout(first); clearInterval(again) }
  }, [businessId])
  if (!s) return null
  const line = [salesWords(s), deliveryWords(s), needsWords(s)?.says].filter(Boolean).join('  ·  ')
  return <div data-added="m28" role="note" aria-label="Today at a glance" title={line} style={{ flexShrink: 0, padding: '3px 12px', fontSize: 12, lineHeight: '18px', color: 'var(--pos-text-secondary, #7A9BB5)', whiteSpace: 'nowrap', overflowX: 'auto', fontVariantNumeric: 'tabular-nums' }}>{line}</div>
}
