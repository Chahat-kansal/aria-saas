'use client'
import { useState } from 'react'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import type { Offer } from '@/lib/aria/proactive/standing-offer'

/** MB4 + G5 — something you do every week, offered once as a standing check. Nothing is drawn when there is nothing to offer. */
export default function StandingOffer() {
  const { data } = useRead<{ offer: Offer | null }>('/api/aria/standing-offer', { quiet: true, what: 'what you do every week' }), [said, setSaid] = useState<string | null>(null), [done, setDone] = useState(false), [busy, setBusy] = useState(false)
  const offer = data?.offer
  if (!offer) return null
  const line = '1px solid var(--divider, rgba(232,237,231,.16))', btn: React.CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 12, fontSize: 15, fontWeight: 600, border: line, background: 'transparent', color: 'inherit', cursor: 'pointer' }
  const answer = async (yes: boolean) => {
    setBusy(true); setSaid(null)
    const r = await saveFetch('/api/aria/standing-offer', { method: 'POST', inline: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: offer.key, yes }) }).catch(() => null), j = await r?.json().catch(() => null) as { says?: string; error?: string } | null
    setSaid(r?.ok ? j?.says ?? 'Saved.' : j?.error ?? 'No connection. Nothing was saved.'); setDone(!!r?.ok); setBusy(false)
  }
  return (
    <section aria-label="Something you do often" style={{ border: line, borderRadius: 14, padding: 16, marginBottom: 24 }}>
      {!done && <>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>Want this done for you?</h2>
        <p style={{ margin: '6px 0 0', fontSize: 15, lineHeight: 1.5, overflowWrap: 'anywhere' }}>{offer.saw} {offer.offer}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          <button style={{ ...btn, background: '#2D5240', borderColor: '#2D5240', color: '#fff' }} disabled={busy} onClick={() => void answer(true)}>{busy ? 'Saving…' : 'Yes, set it up'}</button>
          <button style={btn} disabled={busy} onClick={() => void answer(false)}>No, don’t ask again</button>
        </div>
      </>}
      {said && <p role="status" style={{ margin: done ? 0 : '12px 0 0', fontSize: 15, lineHeight: 1.5 }}>{said}</p>}
    </section>
  )
}
