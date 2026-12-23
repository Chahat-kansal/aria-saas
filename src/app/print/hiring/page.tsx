'use client'
/** TEAM-3 — "we're hiring", one A4 page for the window, with a code people scan. Prints the jobs open right now. */
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { KIND_WORDS, payWords, type Job } from '@/lib/staff/hiring'

export default function HiringPoster() {
  const [d, setD] = useState<{ name: string; link: string; jobs: Job[]; on: boolean; qr: string } | null | 'failed'>(null)
  useEffect(() => { void (async () => {
    try {
      const r = await fetch('/api/staff/hiring'); if (!r.ok) throw new Error()
      const j = await r.json() as { business: { name: string }; link: string; jobs: Job[]; settings: { on: boolean } }
      setD({ name: j.business.name, link: j.link, jobs: j.jobs.filter(x => x.open), on: j.settings.on, qr: await QRCode.toDataURL(j.link, { width: 1200, margin: 2, errorCorrectionLevel: 'M' }) })
    } catch { setD('failed') }
  })() }, [])
  if (d === 'failed') return <p style={{ padding: 24, fontFamily: 'sans-serif' }}>This poster could not be made. Close this tab and try again from the Hiring page.</p>
  if (!d) return <p style={{ padding: 24, fontFamily: 'sans-serif' }}>Making the poster…</p>
  return (
    <div style={{ background: '#fff', color: '#000', minHeight: '100vh', fontFamily: 'Arial, sans-serif', textAlign: 'center', padding: '32px 16px', boxSizing: 'border-box' }}>
      <style>{'@page { size: A4 portrait; margin: 14mm } @media print { .no-print { display: none } }'}</style>
      {(!d.on || !d.jobs.length) && <p className="no-print" role="alert" style={{ fontSize: 16, fontWeight: 700 }}>{d.on ? 'No job is open, so the page behind this code says you are not hiring.' : 'Hiring is switched off, so this code does not open anything yet.'}</p>}
      <p style={{ fontSize: 26, margin: 0 }}>{d.name}</p>
      <h1 style={{ fontWeight: 700, fontSize: 'min(76px, 16vw)', lineHeight: 1, margin: '10px 0 18px' }}>We’re hiring</h1>
      {d.jobs.map(j => <p key={j.id} style={{ fontSize: 24, margin: '6px 0' }}><b>{j.title}</b><br /><span style={{ fontSize: 18 }}>{[KIND_WORDS[j.kind], payWords(j)].filter(Boolean).join(', ')}</span></p>)}
      <img alt="Code that opens our jobs page" src={d.qr} style={{ width: 'min(90mm, 80vw)', display: 'block', margin: '20px auto 8px' }} />
      <p style={{ fontSize: 20, margin: 0 }}>Scan to apply. It takes about two minutes.</p>
      <p style={{ fontSize: 15, overflowWrap: 'anywhere' }}>{d.link.replace(/^https?:\/\//, '')}</p>
      <button type="button" className="no-print" onClick={() => window.print()} style={{ minHeight: 44, padding: '0 22px', fontSize: 16 }}>Print</button>
    </div>
  )
}
