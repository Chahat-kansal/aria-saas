'use client'
/** M180e — pick something you sell, get words tied to what it really sold, change them, and keep them as a draft. Approving is still its own step below. */
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'

const field: React.CSSProperties = { width: '100%', minHeight: 44, background: 'var(--bg-base)', border: '1px solid var(--divider)', borderRadius: 10, padding: '10px 12px', fontSize: 16, color: 'var(--text-primary)', fontFamily: 'inherit', boxSizing: 'border-box' }
const btn: React.CSSProperties = { minHeight: 44, padding: '0 18px', borderRadius: 10, border: '1px solid var(--divider)', background: 'transparent', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }
export function PostFromSales({ businessId, onSaved }: { businessId: string; onSaved: () => void }) {
  const items = useRead<{ products?: Array<{ id: string; name: string; image_url: string | null }> }>('/api/cx-app', { what: 'your items' })
  const [id, setId] = useState(''), [words, setWords] = useState(''), [facts, setFacts] = useState(''), [platform, setPlatform] = useState('instagram'), [busy, setBusy] = useState(''), [said, setSaid] = useState('')
  const list = items.data?.products ?? [], item = list.find(p => p.id === id)
  const suggest = async () => {
    setBusy('words'); setSaid('')
    const r = await saveFetch('/api/social/caption', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ product_id: id, as: 'owner' }) }); setBusy('')
    if (!r.ok) return
    const d = await r.json() as { caption: string; facts?: string }; setWords(d.caption); setFacts(d.facts ?? '')
  }
  const keep = async () => {
    setBusy('keep')
    const r = await saveFetch('/api/social/posts/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, platform, caption: words.trim(), hashtags: [], post_type: 'image', image_url: item?.image_url ?? undefined }) }); setBusy('')
    if (!r.ok) return
    setWords(''); setFacts(''); setId(''); setSaid('Saved as a draft below. Nothing is posted until you approve it.'); onSaved()
  }
  return (
    <section data-post-from-sales style={{ background: 'var(--bg-surface, rgba(255,255,255,0.04))', border: '1px solid var(--divider)', borderRadius: 16, padding: 20, marginBottom: 28 }}>
      <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>Post about something you sell</h2>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: '4px 0 14px' }}>Aria writes from the item’s own description and what the till sold in the last 7 days. It leaves out prices and allergens. You change the words and approve them.</p>
      {items.error ? <p style={{ fontSize: 14, color: 'var(--text-primary)' }}>{items.error} <button type="button" style={btn} onClick={() => void items.reload()}>Try again</button></p> : <>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <select aria-label="Which item" value={id} onChange={e => { setId(e.target.value); setFacts('') }} style={{ ...field, flex: '1 1 220px', width: 'auto', minWidth: 0 }}><option value="">{items.data ? 'Choose an item' : 'Loading your items…'}</option>{list.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <button type="button" style={{ ...btn, opacity: !id || busy ? 0.55 : 1 }} disabled={!id || !!busy} onClick={() => void suggest()}>{busy === 'words' ? 'Writing…' : words ? 'Suggest again' : 'Suggest words'}</button>
        </div>
        {facts && <p data-facts style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: '12px 0 0' }}>{facts}</p>}
        {(words || facts) && <>
          <textarea aria-label="The words" rows={4} maxLength={2000} value={words} onChange={e => setWords(e.target.value)} style={{ ...field, resize: 'vertical', margin: '12px 0 10px' }} />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <select aria-label="Where it is for" value={platform} onChange={e => setPlatform(e.target.value)} style={{ ...field, width: 'auto' }}><option value="instagram">Instagram</option><option value="facebook">Facebook</option></select>
            <button type="button" disabled={!words.trim() || !!busy} style={{ ...btn, background: '#2D5240', border: '1px solid #2D5240', color: '#fff', opacity: !words.trim() || busy ? 0.55 : 1 }} onClick={() => void keep()}>{busy === 'keep' ? 'Saving…' : 'Keep as a draft'}</button>
          </div></>}
      </>}
      <p role="status" style={{ margin: said ? '12px 0 0' : 0, fontSize: 14, color: 'var(--text-primary)' }}>{said}</p>
    </section>
  )
}
