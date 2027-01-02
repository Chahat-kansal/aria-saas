'use client'
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { OwnDomain } from './OwnDomain'
import type { VenueLink } from '@/lib/public/all-links'

const C = { card: '#13131a', border: 'rgba(255,255,255,0.10)', text: '#e8ede7', muted: 'rgba(255,255,255,0.65)', green: '#7FB897', amber: '#fbbf24' }
const GROUPS: Array<[VenueLink['group'], string]> = [['customers', 'For your customers'], ['staff', 'For you and your staff'], ['screens', 'For screens in the shop']]
const btn: React.CSSProperties = { minHeight: 44, minWidth: 44, padding: '0 14px', borderRadius: 9, border: '1px solid ' + C.border, background: 'transparent', color: C.text, fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }

export function AllLinks() {
  const [links, setLinks] = useState<VenueLink[] | null>(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const [open, setOpen] = useState<{ key: string; qr: string } | null>(null)

  useEffect(() => {
    fetch('/api/dashboard/links').then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error); setLinks(d.links ?? []) })
      .catch((e: Error) => setError(e.message || 'Your links could not be loaded. Please refresh the page.'))
  }, [])

  async function copy(l: VenueLink) {
    try { await navigator.clipboard.writeText(l.url); setCopied(l.key); setTimeout(() => setCopied(''), 1800) } catch { setError('Copying is blocked in this browser. Press and hold the link instead.') }
  }
  async function toggleQr(l: VenueLink) {
    if (open?.key === l.key) { setOpen(null); return }
    setOpen({ key: l.key, qr: await QRCode.toDataURL(l.url, { width: 960, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#0a0a0a', light: '#ffffff' } }) })
  }

  return (
    <section aria-label="All your links" style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 16, padding: '20px 16px', marginTop: 16 }}>
      <h2 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 4px', color: C.text }}>All your links</h2>
      <p style={{ fontSize: 13, color: C.muted, margin: '0 0 6px', lineHeight: 1.5 }}>Everything that opens outside this dashboard.</p>
      {error && <p role="alert" style={{ fontSize: 13, color: C.amber, margin: '8px 0' }}>{error}</p>}
      {!links && !error && <p style={{ fontSize: 13, color: C.muted }}>Loading…</p>}
      {links && GROUPS.map(([g, title]) => (
        <div key={g}>
          <h3 style={{ fontSize: 13, fontWeight: 700, color: C.green, margin: '18px 0 4px' }}>{title}</h3>
          {links.filter(l => l.group === g).map(l => (
            <div key={l.key} style={{ padding: '12px 0', borderTop: '1px solid ' + C.border }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: C.text }}>{l.title}</div>
              <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.45 }}>{l.who}</div>
              <a href={l.url} target="_blank" rel="noopener noreferrer" style={{ display: 'block', fontSize: 13, color: C.green, wordBreak: 'break-all', margin: '6px 0' }}>{l.url.replace('https://', '')}</a>
              {l.off && <p style={{ fontSize: 13, color: C.amber, margin: '0 0 6px', lineHeight: 1.45 }}>{l.off.text} <a href={l.off.href} style={{ color: C.amber, fontWeight: 700, display: 'inline-block', padding: '6px 0' }}>{l.off.action}</a></p>}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" style={btn} onClick={() => void copy(l)}>{copied === l.key ? 'Copied' : 'Copy'}</button>
                {l.qr && <button type="button" style={btn} aria-expanded={open?.key === l.key} onClick={() => void toggleQr(l)}>{open?.key === l.key ? 'Hide QR' : 'QR code'}</button>}
              </div>
              {open?.key === l.key && (
                <div style={{ marginTop: 12 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={open.qr} alt={'QR code for ' + l.title} style={{ width: 200, height: 200, borderRadius: 12, display: 'block', marginBottom: 10 }} />
                  <a href={open.qr} download={l.key + '-qr.png'} style={btn}>Download</a>
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
      {links?.some(l => l.key === 'hub') && <OwnDomain page={links.find(l => l.key === 'hub')!.url} />}
    </section>
  )
}
