'use client'
import { useEffect, useRef, useState } from 'react'
import CatchInput from '@/components/catch/CatchInput'
import { saveFetch } from '@/lib/api/save-fetch'
import type { PriceLine } from '@/lib/aria/input/price-photo'

/** M104b / M104d — a picture of another shop's price becomes lines to check. Each is kept only when the owner presses Yes on it. */
type Line = PriceLine & { key: number; dollars: string; pick: string; state: 'ask' | 'saving' | 'saved' | 'no' }
const line = '1px solid color-mix(in srgb, var(--text-primary) 24%, transparent)', money = (c: number) => 'A$' + (c / 100).toFixed(2)
const field: React.CSSProperties = { minHeight: 44, padding: '8px 12px', borderRadius: 10, border: '1px solid color-mix(in srgb, var(--text-primary) 24%, transparent)', background: 'var(--bg-base)', color: 'var(--text-primary)', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box', maxWidth: '100%' }
const btn: React.CSSProperties = { ...field, fontSize: 14, fontWeight: 600, cursor: 'pointer' }, dim: React.CSSProperties = { fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }

export default function PricePhoto({ onSaved }: { onSaved?: () => void }) {
  const file = useRef<HTMLInputElement>(null), [pic, setPic] = useState<string | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [note, setNote] = useState('')
  const [lines, setLines] = useState<Line[] | null>(null), [products, setProducts] = useState<Array<{ id: string; name: string }>>([]), [shop, setShop] = useState(''), [url, setUrl] = useState('')
  useEffect(() => () => { if (pic) URL.revokeObjectURL(pic) }, [pic])

  async function read(f: File) {
    setPic(URL.createObjectURL(f)); setBusy(true); setError(''); setNote(''); setLines(null)
    const body = new FormData(); body.append('file', f)
    const r = await saveFetch('/api/competitor-prices/photo', { alone: true, method: 'POST', body }), d = await r.json().catch(() => null) as { error?: string; shop?: string; note?: string; lines?: PriceLine[]; products?: Array<{ id: string; name: string }> } | null
    setBusy(false)
    if (!r.ok || !d?.lines) { setError(d?.error ?? 'The picture could not be sent. Try again.'); return }
    setShop(d.shop ?? ''); setNote(d.note ?? ''); setProducts(d.products ?? [])
    setLines(d.lines.map((l, key) => ({ ...l, key, dollars: l.cents != null ? (l.cents / 100).toFixed(2) : '', pick: l.product_id ?? '', state: 'ask' })))
  }
  const put = (key: number, x: Partial<Line>) => setLines(all => all?.map(l => (l.key === key ? { ...l, ...x } : l)) ?? null)
  async function yes(l: Line) {
    const cents = Math.round(Number(l.dollars) * 100)
    if (!shop.trim()) { setError('Type the name of the other shop first.'); return }
    if (!l.pick) { setError(`Pick which of your products “${l.name}” is.`); return }
    if (!(cents > 0)) { setError(`Type the price of one “${l.name}”.`); return }
    setError(''); put(l.key, { state: 'saving' })
    const r = await saveFetch('/api/competitor-prices/photo', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ product_id: l.pick, shop: shop.trim(), cents, url: /^https:\/\/\S+$/.test(url.trim()) ? url.trim() : null }) })
    put(l.key, { state: r.ok ? 'saved' : 'ask' }); if (r.ok) onSaved?.()
  }

  return (
    <section aria-label="Prices from a picture" data-testid="price-photo" style={{ background: 'var(--bg-surface)', color: 'var(--text-primary)', borderRadius: 14, padding: 16, marginBottom: 16, border: line }}>
      <h2 style={{ color: 'var(--text-primary)', fontSize: 15, fontWeight: 700, margin: '0 0 4px' }}>Saw a price somewhere?</h2>
      <p style={dim}>Take a picture of the shelf or ticket, or use a screenshot of the product page. Aria copies what is printed. You check each price before it is kept.</p>
      <CatchInput ref={file} hidden label="Picture of a price" busy={busy} error={error || null} accept="image/jpeg,image/png,image/webp" aria-label="Picture of a price" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f) }} />
      <button style={{ ...btn, marginTop: 12 }} disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Reading the picture…' : lines ? 'Use another picture' : 'Choose a picture'}</button>
      {error && <p role="alert" style={{ ...dim, color: 'var(--text-primary)', marginTop: 10, fontWeight: 600 }}>{error}</p>}
      {/* eslint-disable-next-line @next/next/no-img-element -- a picture still on this device */}
      {pic && (busy || lines) && <img src={pic} alt="The picture you chose" style={{ display: 'block', maxWidth: '100%', maxHeight: 260, borderRadius: 10, marginTop: 12, objectFit: 'contain' }} />}
      {lines?.length === 0 && <p style={{ ...dim, marginTop: 12 }}>No price could be read in this picture. {note} Try a closer one.</p>}
      {lines && lines.length > 0 && <>
        {note && <p style={{ ...dim, marginTop: 12 }}>{note}</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
          <label style={{ ...dim, flex: '1 1 200px' }}>Which shop is it?<input value={shop} onChange={e => setShop(e.target.value)} maxLength={80} style={{ ...field, width: '100%', display: 'block', marginTop: 4 }} /></label>
          <label style={{ ...dim, flex: '1 1 200px' }}>Link to the page, if there is one<input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://" inputMode="url" style={{ ...field, width: '100%', display: 'block', marginTop: 4 }} /></label>
        </div>
        {lines.map(l => (
          <div key={l.key} data-testid="price-line" data-state={l.state} style={{ borderTop: line, padding: '14px 0 4px', marginTop: 14 }}>
            <p style={{ fontSize: 15, fontWeight: 600, margin: 0, overflowWrap: 'anywhere', color: 'var(--text-primary)' }}>{l.name}</p>
            <p style={dim}>Printed: {l.price_text || 'no price'}.{l.why && ` ${l.why}`}{l.confidence === 'low' && l.cents != null && ' Hard to read, so check it.'}{l.your_cents != null && l.pick === l.product_id && ` Yours is ${money(l.your_cents)}.`}</p>
            {l.state === 'saved' ? <p role="status" style={{ ...dim, color: 'var(--text-primary)', fontWeight: 600, marginTop: 6 }}>Kept: {money(Math.round(Number(l.dollars) * 100))} at {shop}.</p> : l.state === 'no' ? <p style={{ ...dim, marginTop: 6 }}>Not kept. <button style={{ ...btn, minHeight: 36, padding: '4px 10px' }} onClick={() => put(l.key, { state: 'ask' })}>Undo</button></p> : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end', marginTop: 8 }}>
                <label style={{ ...dim, flex: '1 1 200px' }}>Your product<select value={l.pick} onChange={e => put(l.key, { pick: e.target.value })} style={{ ...field, width: '100%', display: 'block', marginTop: 4 }}><option value="">Pick one</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                <label style={dim}>Price of one<input value={l.dollars} onChange={e => put(l.key, { dollars: e.target.value })} type="number" inputMode="decimal" min={0} step="0.01" style={{ ...field, width: 110, display: 'block', marginTop: 4 }} /></label>
                <button style={{ ...btn, background: '#178260', color: '#fff', border: 'none' }} disabled={l.state === 'saving'} onClick={() => void yes(l)}>{l.state === 'saving' ? 'Keeping…' : 'Yes, keep it'}</button>
                <button style={btn} onClick={() => put(l.key, { state: 'no' })}>No</button>
              </div>)}
          </div>))}
      </>}
    </section>
  )
}
