'use client'
/** TEAM-3 — the few shared pieces of the owner's people screens (new starters, hiring): same look, one place. */
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'

export const C = { card: 'var(--bg-surface)', up: 'var(--bg-elevated)', text: 'var(--text-primary, #E8EDE7)', muted: 'var(--text-secondary, #A8B5A8)', line: 'var(--divider, rgba(232,237,231,0.08))', amber: 'var(--team-warn, #D9822B)' }
export const field: React.CSSProperties = { width: '100%', minHeight: 46, borderRadius: 10, border: '1px solid var(--team-line, rgba(127,127,127,.35))', background: C.up, color: C.text, padding: '8px 12px', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box', marginTop: 5, display: 'block' }
export const btn = (main = false): React.CSSProperties => ({ minHeight: 44, padding: '0 14px', borderRadius: 10, border: main ? 'none' : '1px solid var(--team-line, rgba(127,127,127,.35))', background: main ? 'var(--team-accent, #2D5240)' : 'transparent', color: main ? 'var(--team-on-accent, #fff)' : C.text, fontSize: 14.5, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' })
export const lab: React.CSSProperties = { fontSize: 14, color: C.muted, display: 'block', marginTop: 10 }
export const para: React.CSSProperties = { fontSize: 14.5, lineHeight: 1.5, color: C.muted, margin: '6px 0' }
export const card: React.CSSProperties = { background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: 14, marginBottom: 12 }
export const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }

export async function send(url: string, method: 'POST' | 'PUT', body: unknown): Promise<Record<string, unknown> | null> {
  const r = await saveFetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return r.ok ? await r.json().catch(() => ({})) as Record<string, unknown> : null
}
export function Tabs({ tabs, on, pick }: { tabs: Array<[string, string]>; on: string; pick: (id: string) => void }) {
  return <div role="tablist" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '4px 0 14px' }}>{tabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={on === id} onClick={() => pick(id)} style={btn(on === id)}>{label}</button>)}</div>
}
export function Switch({ on, disabled, label, help, flip }: { on: boolean; disabled?: boolean; label: string; help: string; flip: (v: boolean) => void }) {
  return <label style={{ display: 'flex', alignItems: 'flex-start', gap: 12, cursor: 'pointer', minHeight: 44 }}><input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={e => flip(e.target.checked)} style={{ width: 24, height: 24, marginTop: 2, accentColor: '#2D5240', flexShrink: 0 }} /><span><b style={{ fontSize: 15 }}>{label}</b><span style={{ display: 'block', fontSize: 14, color: C.muted, lineHeight: 1.45 }}>{help}</span></span></label>
}
/** Send a link from the owner's OWN phone or mail app, with the words filled in. Aria sends nothing. */
export function ShareLink({ link, words, mobile, email, subject }: { link: string; words: string; mobile?: string | null; email?: string | null; subject: string }) {
  const [copied, setCopied] = useState(false), text = encodeURIComponent(words)
  return <div>
    <p style={{ ...para, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', background: C.up, padding: 12, borderRadius: 10, color: C.text }}>{words}</p>
    <div style={row}>
      <button type="button" style={btn(true)} onClick={() => { void navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2500) }).catch(() => {}) }}>{copied ? 'Copied' : 'Copy link'}</button>
      <a style={btn()} href={`sms:${(mobile ?? '').replace(/\s/g, '')}?&body=${text}`}>Text it from my phone</a>
      <a style={btn()} href={`mailto:${encodeURIComponent(email ?? '')}?subject=${encodeURIComponent(subject)}&body=${text}`}>Email it</a>
    </div>
  </div>
}
