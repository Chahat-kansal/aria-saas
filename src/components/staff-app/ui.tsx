'use client'
/** TEAM-1 — the staff app's few shared pieces, on the portal's existing palette. Buttons are 48px: this is used one-handed, mid-shift. */
import { useEffect, type CSSProperties, type ReactNode } from 'react'
import { timedFetch } from '@/lib/staff/timed-fetch'

export const T = {
  bg: '#f4f7f5', card: '#ffffff', ink: '#1d2a24', muted: '#5d6e66', line: '#e6ece8', sage: '#7FB897', deep: '#2D5240', tint: '#eef6f1', amber: '#8f5a10', amberTint: '#fbf3e6', red: '#b3302f', redTint: '#fdeeee',
  shadow: '0 1px 2px rgba(45,82,64,.06), 0 8px 24px rgba(45,82,64,.06)', display: 'var(--font-display, Cormorant), serif',
} as const

/** Shift times are the venue's own clock with no zone: read the parts, never let the phone convert them. */
export const hm = (naive: string) => naive.slice(11, 16)
const asDate = (naive: string) => new Date(naive.slice(0, 10) + 'T12:00:00Z')
export const dayWords = (naive: string, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => asDate(naive).toLocaleDateString('en-AU', { ...o, timeZone: 'UTC' })
export function whenWords(naive: string, today: string): string {
  const d = Math.round((asDate(naive).getTime() - asDate(today).getTime()) / 86_400_000)
  return d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : dayWords(naive, { weekday: 'long', day: 'numeric', month: 'short' })
}
/** The day an instant fell on for the person looking. Cutting the date off a UTC time shows yesterday until mid-morning here. */
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
export const money = (cents: number) => '$' + (cents / 100).toFixed(2)
export const hoursWords = (h: number) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ''}` }

/** One call, one sentence back when it fails. Never throws, and always answers (timed-fetch.ts), so a button comes back when the signal goes. */
export async function send(url: string, method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', body?: unknown): Promise<{ ok: boolean; error: string; data: Record<string, unknown> }> {
  try {
    const form = body instanceof FormData
    const r = await timedFetch(url, { method, ...(body === undefined ? {} : form ? { body: body as FormData } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })
    const d = await r.json().catch(() => ({})) as Record<string, unknown>
    if (r.ok) return { ok: true, error: '', data: d }
    if (r.status === 401) return { ok: false, error: 'You have been signed out. Sign in and try again.', data: d }
    return { ok: false, error: r.status < 500 && typeof d.error === 'string' ? d.error : 'That did not save. Please try again.', data: d }
  } catch { return { ok: false, error: 'No connection. Check your signal and try again.', data: {} } }
}

export function Card({ children, accent, style }: { children: ReactNode; accent?: string; style?: CSSProperties }) {
  return <section style={{ background: T.card, borderRadius: 18, boxShadow: T.shadow, border: '1px solid ' + T.line, ...(accent ? { borderLeft: '4px solid ' + accent } : {}), padding: 16, ...style }}>{children}</section>
}
export function Title({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, margin: '24px 4px 10px' }}><h2 style={{ fontSize: 15, fontWeight: 600, color: T.ink, margin: 0 }}>{children}</h2>{right}</div>
}
type Kind = 'main' | 'soft' | 'plain' | 'warn'
const look: Record<Kind, CSSProperties> = {
  main: { background: T.deep, color: '#fff', border: '1px solid ' + T.deep }, soft: { background: T.tint, color: T.deep, border: '1px solid #d5e6db' },
  plain: { background: '#fff', color: T.ink, border: '1px solid #cfd9d3' }, warn: { background: '#fff', color: T.red, border: '1px solid #e7b9b8' },
}
export function Btn({ kind = 'main', busy, children, style, ...p }: { kind?: Kind; busy?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} style={{ minHeight: 48, borderRadius: 13, padding: '0 16px', fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', opacity: p.disabled || busy ? 0.55 : 1, ...look[kind], ...style }}>{busy ? 'Saving…' : children}</button>
}
export function Note({ tone = 'bad', children }: { tone?: 'bad' | 'good' | 'warn'; children: ReactNode }) {
  const c = tone === 'bad' ? [T.redTint, T.red] : tone === 'warn' ? [T.amberTint, T.amber] : [T.tint, T.deep]
  return <p role={tone === 'bad' ? 'alert' : 'status'} style={{ margin: '10px 0 0', background: c[0], color: c[1], borderRadius: 12, padding: '10px 13px', fontSize: 14, lineHeight: 1.45 }}>{children}</p>
}
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', key)
    const was = document.body.style.overflow; document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = was }
  }, [onClose])
  return (
    <div className="team-sheet" onClick={e => { if (e.target === e.currentTarget) onClose() }} style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(20,32,26,.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ background: T.card, width: '100%', maxWidth: 560, maxHeight: '88vh', overflowY: 'auto', borderRadius: '22px 22px 0 0', padding: '18px 18px calc(22px + env(safe-area-inset-bottom))' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 6 }}>
          <h2 style={{ fontFamily: T.display, fontSize: 23, fontWeight: 600, color: T.ink, margin: 0, fontVariantNumeric: 'lining-nums' }}>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" style={{ width: 44, height: 44, borderRadius: 22, border: 'none', background: T.tint, color: T.deep, fontSize: 18, cursor: 'pointer', flexShrink: 0 }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}
export const FIELD: CSSProperties = { width: '100%', minHeight: 48, borderRadius: 12, border: '1px solid #cfd9d3', padding: '10px 13px', fontSize: 16, color: T.ink, background: '#fff', fontFamily: 'inherit', boxSizing: 'border-box' }
export function Label({ text, children }: { text: string; children: ReactNode }) {
  return <label style={{ display: 'block', fontSize: 14, color: T.ink, fontWeight: 500, marginTop: 14 }}><span style={{ display: 'block', marginBottom: 6 }}>{text}</span>{children}</label>
}

/** A set of buttons under one question. Not a <label>: that would rename every button inside it. */
export function Group({ text, children }: { text: string; children: ReactNode }) {
  return <div role="group" aria-label={text} style={{ fontSize: 14, color: T.ink, fontWeight: 500, marginTop: 14 }}><span style={{ display: 'block', marginBottom: 6 }}>{text}</span>{children}</div>
}

export function PageTop({ title, sub }: { title: string; sub?: string }) {
  return <header style={{ marginBottom: 18 }}><h1 style={{ fontFamily: T.display, fontSize: 28, fontWeight: 600, color: T.ink, margin: 0, lineHeight: 1.15 }}>{title}</h1>{sub && <p style={{ fontSize: 14, color: T.muted, margin: '5px 0 0', lineHeight: 1.45 }}>{sub}</p>}</header>
}
