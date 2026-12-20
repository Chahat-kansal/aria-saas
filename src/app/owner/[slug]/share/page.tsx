'use client'
import { useEffect, useState } from 'react'
import { useOwnerBusiness } from '../OwnerBusinessContext'
import { INK, SUBTEXT } from '@/app/owner/theme'

// PARITY-14+15 P1 — where a share from the phone's share sheet lands (owner-sw.js stashed it).
// Uploads the stashed files with the owner's session, clears the stash, then opens Ask with them
// attached and any shared words in the composer — NOT sent. Every failure is said out loud.
const SHARE_CACHE = 'aria-owner-share-v1'

export default function OwnerSharePage() {
  const business = useOwnerBusiness()
  const [state, setState] = useState<'working' | 'empty' | 'error'>('working')
  const [note, setNote] = useState('')

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (typeof caches === 'undefined') { setState('empty'); return }
      const cache = await caches.open(SHARE_CACHE)
      const metaRes = await cache.match('/__owner_share__/meta')
      if (!metaRes) { setState('empty'); return }
      const meta = await metaRes.json() as { title?: string; text?: string; url?: string; files?: string[] }
      const form = new FormData()
      form.set('business_id', business.id)
      for (const k of ['title', 'text', 'url'] as const) if (meta[k]) form.set(k, String(meta[k]))
      for (const key of meta.files ?? []) {
        const r = await cache.match(key)
        if (!r) continue
        const blob = await r.blob()
        const name = decodeURIComponent(r.headers.get('X-File-Name') ?? 'shared')
        form.append('files', new File([blob], name, { type: blob.type }))
      }
      const res = await fetch('/api/owner/share', { method: 'POST', body: form })
      const j = await res.json().catch(() => ({})) as { landing?: string; skipped?: number; failed?: number; error?: string }
      if (cancelled) return
      if (!res.ok || !j.landing) { setState('error'); setNote(j.error ?? 'The shared files could not be saved.'); return }
      for (const k of await cache.keys()) await cache.delete(k)
      if ((j.skipped ?? 0) + (j.failed ?? 0) > 0) setNote(((j.skipped ?? 0) + (j.failed ?? 0)) + ' item(s) could not be added (only photos and PDFs up to 20 MB, five at a time).')
      window.location.replace(j.landing)
    })().catch(e => { if (!cancelled) { setState('error'); setNote((e as Error).message) } })
    return () => { cancelled = true }
  }, [business.id])

  return (
    <div style={{ padding: 24 }}>
      <div style={{ fontWeight: 700, fontSize: 20, color: INK }}>
        {state === 'working' ? 'Bringing that into Ask…' : state === 'empty' ? 'Nothing to bring in' : 'That didn’t come through'}
      </div>
      <div style={{ fontSize: 14, color: SUBTEXT, marginTop: 8, lineHeight: 1.5 }} role="status">
        {state === 'empty' ? 'Share a photo or PDF to Aria from your phone’s share sheet and it opens in Ask, ready for your question.' : note}
      </div>
      {state !== 'working' && (
        <a href="/dashboard/ask-aria" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, marginTop: 16, padding: '0 20px', borderRadius: 999, background: INK, color: '#fff', textDecoration: 'none', fontWeight: 600 }}>Open Ask</a>
      )}
    </div>
  )
}
