import type { ReactNode } from 'react'
/**
 * PARITY-RESEARCH P2 — the page title of a web citation, or null when this link is not one.
 * A citation is an http(s) link whose text starts with "Source:" (the form the Ask prompt asks for and
 * the server-side citation pass writes).
 */
export function webSourceLabel(children: ReactNode, href: string | undefined): string | null {
  if (!href || !/^https?:\/\//i.test(href)) return null
  const text = (Array.isArray(children) ? children : [children]).map(c => (typeof c === 'string' || typeof c === 'number' ? String(c) : '')).join('').trim()
  const m = /^Source:\s*(.*)$/i.exec(text)
  return m ? (m[1].trim() || href) : null
}

export function webSourceHost(href: string | undefined): string {
  try { return new URL(href ?? '').hostname.replace(/^www\./, '') } catch { return href ?? '' }
}
