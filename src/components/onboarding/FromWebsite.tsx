'use client'
/** V16 — "start from my website". Shows what was read, as plain text, each part with its own tick. Nothing goes into the form until the owner presses, and nothing typed already is replaced unless ticked. */
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import type { SiteFacts, SitePreviewResult } from '@/app/api/site-preview/route'
import { fullWeek } from '@/lib/onboarding/full-week'
import { DAY_NAMES, formatAuTime, type EditorDay } from '@/lib/trading-hours'

export interface SiteForm { website: string; trading_name: string; legal_name: string; phone: string; address: string; city: string; business_state: string; postcode: string; site_hours: EditorDay[]; products: Array<{ name: string; price: string; category: string }> }
type Part = 'name' | 'phone' | 'address' | 'hours' | 'items'
const INK = '#0a0a0a', SOFT = '#555', FB = "var(--font-body, 'Outfit'), system-ui, sans-serif", btn: React.CSSProperties = { minHeight: 46, padding: '0 16px', borderRadius: 12, border: 'none', background: INK, color: '#fff', fontSize: 14, fontWeight: 700, fontFamily: FB, cursor: 'pointer' }
const addressLine = (a: NonNullable<SiteFacts['address']>) => [a.line1, [a.suburb, a.state, a.postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ')

export function FromWebsite({ form, set, onAddress }: { form: SiteForm; set: (k: keyof SiteForm, v: never) => void; onAddress: () => void }) {
  const [busy, setBusy] = useState(false), [f, setF] = useState<SiteFacts | null>(null), [from, setFrom] = useState(''), [error, setError] = useState(''), [said, setSaid] = useState(''), [on, setOn] = useState<Record<Part, boolean>>({ name: true, phone: true, address: true, hours: true, items: true })
  const put = (k: keyof SiteForm, v: unknown) => set(k, v as never)
  const look = async () => {
    setBusy(true); setF(null); setError(''); setSaid('')
    try {
      const r = await saveFetch('/api/site-preview', { inline: true, alone: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: form.website.trim(), read: true }) }), d = await r.json() as SitePreviewResult
      if (!d.ok) setError(d.message || 'That site could not be read just now. You can type it in below.'); else if (!d.facts) setError('That site could not be read. You can type it in below.')
      else { setF(d.facts); setFrom(d.domain); setOn({ name: !form.trading_name, phone: !form.phone, address: !form.address, hours: !form.site_hours?.length, items: !form.products.length }) }
    } catch { setError('That site could not be read just now. You can type it in below.') }
    setBusy(false)
  }
  const use = () => {
    if (!f) return; const done: string[] = []
    if (on.name && f.name) { put('trading_name', f.name); put('legal_name', f.name); done.push('name') }
    if (on.phone && f.phone) { put('phone', f.phone); done.push('phone') }
    if (on.address && f.address) { put('address', f.address.line1); put('city', f.address.suburb); put('business_state', f.address.state); put('postcode', f.address.postcode); put('lat' as never, ''); put('lng' as never, ''); put('place_id' as never, ''); put('formatted_address' as never, ''); onAddress(); done.push('address') }
    if (on.hours && f.hours.length) { put('site_hours', fullWeek(f.hours)); done.push('opening hours') }
    if (on.items && f.items.length) { const had = new Set(form.products.map(p => p.name.trim().toLowerCase())); put('products', [...form.products.filter(p => p.name.trim()), ...f.items.filter(i => !had.has(i.name.toLowerCase()))]); done.push(f.items.length === 1 ? '1 item' : f.items.length + ' items') }
    setF(null); setSaid(done.length ? `Filled in: ${done.join(', ')}. Check them as you go. You can change any of it.` : 'Nothing was ticked, so nothing was filled in.')
  }
  const row = (k: Part, label: string, body: React.ReactNode) => (
    <label key={k} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '12px 0', borderTop: '1px solid rgba(10,10,10,0.1)', cursor: 'pointer' }}>
      <input type="checkbox" checked={on[k]} onChange={e => setOn(o => ({ ...o, [k]: e.target.checked }))} style={{ width: 22, height: 22, margin: 0, flexShrink: 0, accentColor: INK }} />
      <span style={{ minWidth: 0, fontSize: 14, lineHeight: 1.5, color: INK, overflowWrap: 'anywhere' }}><b style={{ display: 'block' }}>{label}</b>{body}</span>
    </label>
  )
  return (
    <section data-from-website style={{ background: '#fff', border: '1.5px solid rgba(10,10,10,0.15)', borderRadius: 14, padding: 16, fontFamily: FB }}>
      <h2 style={{ fontSize: 16, fontWeight: 700, color: INK, margin: 0 }}>Have a website? Start from it</h2>
      <p style={{ fontSize: 14, color: SOFT, lineHeight: 1.5, margin: '4px 0 12px' }}>Aria looks for your name, hours, address and menu there, and you choose what to keep.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input type="url" inputMode="url" autoCapitalize="none" aria-label="Your website" value={form.website} onChange={e => put('website', e.target.value)} placeholder="yourshop.com.au" className="onboard-input" style={{ flex: '1 1 180px', minWidth: 0, minHeight: 46, padding: '0 14px', borderRadius: 12, border: '1.5px solid rgba(10,10,10,0.15)', background: '#fff', color: INK, fontSize: 16, fontFamily: FB, outline: 'none', boxSizing: 'border-box' }} />
        <button type="button" onClick={() => void look()} disabled={busy || !form.website.trim()} style={{ ...btn, opacity: busy || !form.website.trim() ? 0.5 : 1 }}>{busy ? 'Reading…' : 'Read it'}</button>
      </div>
      {error && <p role="alert" style={{ fontSize: 14, color: INK, margin: '12px 0 0', lineHeight: 1.5 }}>{error}</p>}
      <p role="status" style={{ fontSize: 14, color: INK, margin: said ? '12px 0 0' : 0, lineHeight: 1.5 }}>{said}</p>
      {f && <div data-found style={{ marginTop: 14 }}>
        <p style={{ fontSize: 14, color: INK, margin: '0 0 10px', lineHeight: 1.5 }}>{f.missing.length === 5 ? `Nothing could be read from ${from}. You can type it in below.` : `Found on ${from}. Untick anything that is wrong or old.`}</p>
        {f.name && row('name', 'Name', f.name)}
        {f.phone && row('phone', 'Phone', f.phone)}
        {f.address && row('address', 'Address', addressLine(f.address))}
        {f.hours.length > 0 && row('hours', 'Opening hours', <>{fullWeek(f.hours).map(h => <span key={h.day_of_week} style={{ display: 'block' }}>{DAY_NAMES[h.day_of_week]}: {h.is_closed ? (f.hours.some(x => x.day_of_week === h.day_of_week) ? 'closed' : 'not on the site, so it is saved as closed') : `${formatAuTime(h.open)} to ${formatAuTime(h.close)}`}</span>)}</>)}
        {f.items.length > 0 && row('items', f.items.length === 1 ? '1 item' : f.items.length + ' items', <span style={{ display: 'block', maxHeight: 220, overflowY: 'auto' }}>{f.items.map(i => <span key={i.name} style={{ display: 'block' }}>{i.name}, ${i.price}</span>)}</span>)}
        {f.missing.length > 0 && f.missing.length < 5 && <p style={{ fontSize: 14, color: SOFT, margin: '4px 0 0', padding: '12px 0 0', borderTop: '1px solid rgba(10,10,10,0.1)', lineHeight: 1.5 }}>Not found: {f.missing.join(', ')}.</p>}
        {f.no_price > 0 && <p style={{ fontSize: 14, color: SOFT, margin: '6px 0 0', lineHeight: 1.5 }}>{f.no_price} {f.no_price === 1 ? 'item has' : 'items have'} no price there, so {f.no_price === 1 ? 'it is' : 'they are'} left out.</p>}
        {f.items.length > 0 && <p style={{ fontSize: 14, color: SOFT, margin: '6px 0 0', lineHeight: 1.5 }}>Allergens are not read from your site. Add them yourself on each item.</p>}
        {f.missing.length < 5 && <button type="button" onClick={use} style={{ ...btn, width: '100%', marginTop: 14 }}>Use what is ticked</button>}
      </div>}
    </section>
  )
}
