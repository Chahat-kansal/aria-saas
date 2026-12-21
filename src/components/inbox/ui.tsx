'use client'
import type { CSSProperties, ReactNode } from 'react'

// INBOX-1 — the inbox's design tokens: the dashboard's dark palette (forest green #2D5240 + sage #7FB897),
// Inter body, 44px touch targets, works at 375px.
export const T = {
  ink: '#E8EDE7', soft: 'rgba(232,237,231,0.6)', body: 'rgba(232,237,231,0.88)',
  bg: 'var(--bg-base, #0f0f13)', surface: 'var(--bg-surface, #13131a)', raised: 'rgba(255,255,255,0.04)',
  green: '#2D5240', sage: '#7FB897', warn: '#E8B04A', bad: '#ff6b6b',
  border: '1px solid rgba(127,184,151,0.22)', rule: 'rgba(255,255,255,0.08)',
  font: 'Inter, system-ui, -apple-system, sans-serif', serif: 'var(--font-fraunces, Fraunces), serif',
}

export const CHANNEL_META: Record<string, { label: string; icon: string }> = {
  web: { label: 'Website chat', icon: '💬' }, sms: { label: 'SMS', icon: '📱' }, email: { label: 'Email', icon: '✉️' }, whatsapp: { label: 'WhatsApp', icon: '🟢' },
}

export function ago(iso: string | null | undefined): string {
  if (!iso) return ''
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'now'
  if (m < 60) return m + 'm'
  const h = Math.floor(m / 60)
  if (h < 24) return h + 'h'
  return Math.floor(h / 24) + 'd'
}

export function Btn(props: { children: ReactNode; onClick?: () => void; primary?: boolean; danger?: boolean; disabled?: boolean; small?: boolean; style?: CSSProperties; title?: string; type?: 'button' | 'submit' }) {
  const { primary, danger, small } = props
  return (
    <button type={props.type ?? 'button'} title={props.title} disabled={props.disabled} onClick={props.onClick}
      style={{
        minHeight: small ? 36 : 44, padding: small ? '0 12px' : '0 16px', borderRadius: 12, border: T.border,
        background: primary ? T.green : danger ? 'rgba(255,107,107,0.12)' : T.raised, color: danger ? T.bad : T.ink,
        fontSize: small ? 13 : 14, fontWeight: 600, fontFamily: T.font, cursor: props.disabled ? 'default' : 'pointer',
        opacity: props.disabled ? 0.5 : 1, whiteSpace: 'nowrap', ...props.style,
      }}>
      {props.children}
    </button>
  )
}

export function Chip(props: { children: ReactNode; active?: boolean; onClick?: () => void }) {
  return (
    <button type="button" onClick={props.onClick}
      style={{ minHeight: 36, padding: '0 12px', borderRadius: 18, border: T.border, background: props.active ? T.green : 'transparent', color: T.ink, fontSize: 13, fontWeight: props.active ? 700 : 500, fontFamily: T.font, cursor: 'pointer', whiteSpace: 'nowrap' }}>
      {props.children}
    </button>
  )
}

export function Card(props: { children: ReactNode; style?: CSSProperties }) {
  return <div style={{ background: T.surface, border: T.border, borderRadius: 16, padding: 14, ...props.style }}>{props.children}</div>
}

export const inputStyle: CSSProperties = {
  width: '100%', minHeight: 44, padding: '10px 12px', borderRadius: 12, border: T.border, background: 'rgba(0,0,0,0.25)',
  color: T.ink, fontSize: 15, fontFamily: T.font, boxSizing: 'border-box',
}

export async function api<J = Record<string, unknown>>(url: string, init?: RequestInit & { json?: unknown }): Promise<J> {
  const res = await fetch(url, {
    ...init,
    headers: init?.json !== undefined ? { 'content-type': 'application/json' } : init?.headers,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((j as { error?: string }).error ?? 'Request failed (' + res.status + ')')
  return j as J
}
