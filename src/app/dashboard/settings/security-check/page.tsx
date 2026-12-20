'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'

// PARITY-14+15 P2 (P7) — "Is my business safe?" Read-only checks from what Aria already records.
interface Check { id: string; title: string; status: 'ok' | 'attention' | 'unknown'; detail: string; fix?: { label: string; href: string } }
interface Resp { overall: 'ok' | 'attention' | 'unknown'; checks: Check[]; recent_sign_ins: Array<{ device: string; location: string | null; when: string | null; current: boolean }> | null }

const DOT: Record<Check['status'], { c: string; t: string }> = { ok: { c: '#2D7A4F', t: 'OK' }, attention: { c: '#B45309', t: 'Look at this' }, unknown: { c: '#6B7280', t: 'Couldn’t check' } }

export default function SecurityCheckPage() {
  const [data, setData] = useState<Resp | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => { fetch('/api/aria/security-check').then(r => r.ok ? r.json() : Promise.reject(new Error())).then(setData).catch(() => setErr(true)) }, [])

  return (
    <div style={{ maxWidth: 640, margin: '0 auto', padding: '16px 14px 40px' }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px', color: 'var(--text-primary)' }}>Security check</h1>
      <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 16px' }}>Is your business safe? Checked just now from your account and Aria’s own records.</p>
      {err && <div role="alert" style={{ color: '#b91c1c', fontSize: 14 }}>The security check couldn’t run just now. Try again shortly.</div>}
      {!data && !err && <div style={{ color: 'var(--text-secondary)', fontSize: 14 }}>Checking…</div>}
      {data && (
        <>
          <div role="status" style={{ padding: 14, borderRadius: 14, marginBottom: 14, background: data.overall === 'ok' ? '#E8F5EE' : data.overall === 'attention' ? '#FFF4E5' : '#F3F4F6', color: '#111', fontWeight: 600 }}>
            {data.overall === 'ok' ? 'Everything we can check looks good.' : data.overall === 'attention' ? 'A few things need a look.' : 'Some checks couldn’t run — the rest are below.'}
          </div>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {data.checks.map(c => (
              <li key={c.id} style={{ background: 'var(--bg-surface)', border: '1px solid var(--divider)', borderRadius: 14, padding: 14, marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-primary)' }}>{c.title}</span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: DOT[c.status].c }}>{DOT[c.status].t}</span>
                </div>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '4px 0 0', lineHeight: 1.45 }}>{c.detail}</p>
                {c.fix && <Link href={c.fix.href} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 13, fontWeight: 600, color: '#2D5240' }}>{c.fix.label} →</Link>}
              </li>
            ))}
          </ul>
          {data.recent_sign_ins && data.recent_sign_ins.length > 0 && (
            <section style={{ marginTop: 18 }}>
              <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>Recent sign-ins</h2>
              <ul style={{ listStyle: 'none', padding: 0 }}>
                {data.recent_sign_ins.map((s, i) => (
                  <li key={i} style={{ fontSize: 13, color: 'var(--text-primary)', padding: '8px 0', borderTop: '1px solid var(--divider)' }}>
                    {s.device}{s.location ? ' · ' + s.location : ''}{s.current ? ' · this device' : ''}{s.when ? ' · ' + new Date(s.when).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  )
}
