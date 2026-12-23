'use client'
import { useEffect, useState } from 'react'
import { LABEL_START, scanLabel, readLabel, type LabelFormat, type LabelProduct } from '@/lib/pos/scale-label'

/** POS-2 — how this shop's scale prints its labels. Off until the owner turns it on; a label can be tried before saving. */
const line = '1px solid color-mix(in srgb, currentColor 32%, transparent)'
const btn: React.CSSProperties = { minHeight: 44, padding: '8px 16px', borderRadius: 10, border: line, background: 'transparent', color: 'var(--text-primary)', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }
const main: React.CSSProperties = { ...btn, border: 'none', background: '#2D5240', color: '#fff' }
const field: React.CSSProperties = { minHeight: 44, width: '100%', boxSizing: 'border-box', fontSize: 16, borderRadius: 10, border: line, background: 'var(--bg-surface)', color: 'var(--text-primary)', padding: '0 12px', fontFamily: 'inherit' }
const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0' }
type Form = { on: boolean; price: string; weight: string; itemDigits: 4 | 5 | 6; priceCheck: boolean }
const toForm = (l: LabelFormat): Form => ({ ...l, price: l.price.join(', '), weight: l.weight.join(', ') })
const split = (s: string) => s.split(/[^\d]+/).filter(Boolean)

export default function LabelSettingsPage() {
  const [form, setForm] = useState<Form | null>(null), [busy, setBusy] = useState(false), [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null)
  const [tried, setTried] = useState(''), [products, setProducts] = useState<LabelProduct[] | null>(null)
  useEffect(() => {
    // A second answer that comes late must not undo what the owner has already changed on screen.
    fetch('/api/pos/till-options', { cache: 'no-store' }).then(async r => { const d = await r.json(); if (r.ok && d.scale_labels) setForm(now => now ?? toForm(d.scale_labels)); else throw new Error() }).catch(() => setSaid({ text: 'This could not be read. Reload the page.', bad: true }))
    fetch('/api/pos/products').then(async r => { if (r.ok) setProducts((await r.json()).products ?? []) }).catch(() => {})
  }, [])
  const asFormat = (f: Form): LabelFormat => ({ on: f.on, price: split(f.price), weight: split(f.weight), itemDigits: f.itemDigits, priceCheck: f.priceCheck })
  const wrong = (f: LabelFormat) => {
    const all = [...f.price, ...f.weight]
    if (all.length === 0) return 'Enter what your labels start with.'
    if (all.some(x => !LABEL_START.test(x))) return 'A label starts with 02, or with 20 to 29.'
    return f.price.some(x => f.weight.includes(x)) ? 'Price labels and weight labels cannot start with the same two digits.' : null
  }
  async function save() {
    if (!form) return
    const f = asFormat(form), bad = wrong(f)
    if (bad) { setSaid({ text: bad, bad: true }); return }
    setBusy(true); setSaid(null)
    const r = await fetch('/api/pos/till-options', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scale_labels: f }) }).catch(() => null), d = await r?.json().catch(() => null)
    setBusy(false)
    if (r?.ok && d?.scale_labels) { setForm(toForm(d.scale_labels)); setSaid({ text: 'Saved. A till that is open picks it up when it is reloaded.' }) } else setSaid({ text: 'This was not saved. Try again.', bad: true })
  }
  const trial = (() => {
    const code = tried.replace(/\D/g, '')
    if (!form || code.length < 12) return null
    const f = { ...asFormat(form), on: true }, bad = wrong(f)
    if (bad) return bad
    const exact = (products ?? []).find(p => p.barcode === code || p.sku === code)
    if (exact) return `${exact.name} has exactly this barcode, so it is rung up at its own price.`
    const l = readLabel(code, f)
    if (!l) return 'This is not one of your labels: it starts with something else.'
    if ('error' in l) return l.error
    const read = `Item code ${l.item}, ${l.kind === 'price' ? `price A$${(l.value / 100).toFixed(2)}` : `weight ${(l.value / 1000).toFixed(3)}kg`}. `
    if (!products) return read + 'Your items could not be read, so the item is not checked.'
    const r = scanLabel(code, products, f)!
    return read + ('error' in r ? r.error : `The till rings up ${r.product.name} for A$${r.product.price.toFixed(2)}.`)
  })()
  const valueDigits = form ? 10 - form.itemDigits - (form.priceCheck ? 1 : 0) : 0
  return (
    <div style={{ padding: '24px 16px', maxWidth: 640, color: 'var(--text-primary)', fontFamily: "'Manrope',sans-serif" }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px' }}>Scale labels</h1>
      <p style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary)', margin: '0 0 16px' }}>For labels your scale prints with the price or the weight inside the barcode. Scan one at the till and the item goes in at that price. An item with exactly the scanned barcode always comes first.</p>
      {form && <>
        <div style={row}><span style={{ flex: 1, fontSize: 16, fontWeight: 600 }}>Read scale labels</span><button type="button" role="switch" aria-checked={form.on} aria-label="Read scale labels" style={{ ...(form.on ? main : btn), minWidth: 64 }} onClick={() => setForm({ ...form, on: !form.on })}>{form.on ? 'On' : 'Off'}</button></div>
        <label style={{ display: 'block', fontSize: 14, padding: '8px 0' }}>Price labels start with<input style={{ ...field, marginTop: 6 }} inputMode="numeric" value={form.price} placeholder="None" onChange={e => setForm({ ...form, price: e.target.value.slice(0, 20) })} /></label>
        <label style={{ display: 'block', fontSize: 14, padding: '8px 0' }}>Weight labels start with<input style={{ ...field, marginTop: 6 }} inputMode="numeric" value={form.weight} placeholder="None" onChange={e => setForm({ ...form, weight: e.target.value.slice(0, 20) })} /></label>
        <div style={{ fontSize: 14, padding: '8px 0' }}>Digits in the item code<div style={{ display: 'flex', gap: 8, marginTop: 6 }}>{([4, 5, 6] as const).map(n => <button key={n} type="button" aria-pressed={form.itemDigits === n} style={{ ...(form.itemDigits === n ? main : btn), flex: 1 }} onClick={() => setForm({ ...form, itemDigits: n })}>{n}</button>)}</div></div>
        <div style={row}><span style={{ flex: 1, fontSize: 14 }}>There is an extra check digit before the price or weight</span><button type="button" role="switch" aria-checked={form.priceCheck} aria-label="Extra check digit" style={{ ...(form.priceCheck ? main : btn), minWidth: 64 }} onClick={() => setForm({ ...form, priceCheck: !form.priceCheck })}>{form.priceCheck ? 'Yes' : 'No'}</button></div>
        <p style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary)', margin: '4px 0 12px' }}>So a label is: 2 digits to start, {form.itemDigits} for the item, {form.priceCheck ? '1 to check, ' : ''}{valueDigits} for the price in cents or the weight in grams, and 1 to check the whole. Put the item code in the item&apos;s SKU.</p>
        <label style={{ display: 'block', fontSize: 14, padding: '8px 0' }}>Try a label: scan it here<input style={{ ...field, marginTop: 6 }} inputMode="numeric" value={tried} placeholder="13 digits" onChange={e => setTried(e.target.value.slice(0, 20))} /></label>
        {trial && <p role="status" style={{ fontSize: 14, lineHeight: 1.5, padding: 10, borderRadius: 10, border: line, margin: '4px 0 8px' }}>{trial}</p>}
        {said && <p role={said.bad ? 'alert' : 'status'} style={{ fontSize: 14, padding: 10, borderRadius: 10, margin: '8px 0', background: said.bad ? '#5B1F1A' : '#2D5240', color: '#fff' }}>{said.text}</p>}
        <button type="button" style={{ ...main, marginTop: 8, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
      </>}
      {!form && said && <p role="alert">{said.text}</p>}
    </div>
  )
}
