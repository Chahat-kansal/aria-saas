'use client'
/** M208 — "use my own web address": the steps, filled in with the shop's own address and page. */
import { useState } from 'react'
import { DOMAIN_LIMIT, domainSteps, readDomain } from '@/lib/public/own-domain'

export function OwnDomain({ page }: { page: string }) {
  const [typed, setTyped] = useState(''), domain = readDomain(typed), C = { border: 'rgba(255,255,255,0.10)', text: '#e8ede7', muted: 'rgba(255,255,255,0.65)' }
  return (
    <div data-own-domain style={{ borderTop: '1px solid ' + C.border, marginTop: 18, paddingTop: 18 }}>
      <h3 style={{ fontSize: 15, fontWeight: 700, color: C.text, margin: '0 0 4px' }}>Use your own web address</h3>
      <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.5, margin: '0 0 12px' }}>If you own one, it can open your customer page. Your present links and QR codes keep working.</p>
      <input aria-label="Your web address" placeholder="yourshop.com.au" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={typed} onChange={e => setTyped(e.target.value)} style={{ width: '100%', maxWidth: 360, minHeight: 44, boxSizing: 'border-box', fontSize: 16, padding: '10px 12px', borderRadius: 9, border: '1px solid ' + C.border, background: 'transparent', color: C.text, fontFamily: 'inherit' }} />
      {domain ? <>
        <ol style={{ listStyle: 'decimal', margin: '14px 0 0', paddingLeft: 22, color: C.text, fontSize: 14, lineHeight: 1.55, overflowWrap: 'anywhere' }}>{domainSteps(domain, page).map(s => <li key={s} style={{ marginBottom: 8 }}>{s}</li>)}</ol>
        <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.5, margin: '8px 0 0' }}>{DOMAIN_LIMIT}</p>
      </> : typed.trim().length > 5 && <p role="status" style={{ fontSize: 13, color: C.text, margin: '10px 0 0' }}>Type it like yourshop.com.au</p>}
    </div>
  )
}
