/**
 * PARITY-14+15 P1 (N1–N3) — THE OWNER APP AS AN INSTALLABLE PHONE APP.
 *
 * The root manifest (src/app/manifest.ts) installs the DASHBOARD. The owner app (/owner/<slug>) gets
 * its OWN per-business manifest, so "Add to Home Screen" from the owner app opens the owner app, with:
 *   · shortcuts  — long-press the icon: Today tile, Ask Aria, Decisions (N3 "today" widget page)
 *   · share_target — share a photo/PDF from the phone's share sheet straight into Ask (POST
 *                    multipart to /owner/<slug>/share-in; the service worker catches it, and a
 *                    server route catches it when no worker is running)
 *
 * Pure: no I/O, so the manifest a phone sees is exactly what the tests assert.
 */

export interface ManifestBusiness { slug: string; name: string }

/** Kinds the share sheet may hand us. Ask reads images and PDFs; text/URLs become a draft. */
export const SHARE_ACCEPT = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'] as const
export const SHARE_MAX_FILES = 5
export const SHARE_MAX_BYTES = 20 * 1024 * 1024

export function ownerBase(slug: string): string {
  return '/owner/' + encodeURIComponent(slug)
}

export function shareActionPath(slug: string): string {
  return ownerBase(slug) + '/share-in'
}

/** "Sip Café" → "Sip Café" (≤ 12 chars for the home-screen label, never empty). */
export function shortName(name: string): string {
  const n = String(name ?? '').trim() || 'Aria'
  return n.length <= 12 ? n : n.slice(0, 11).trimEnd() + '…'
}

export function ownerManifest(b: ManifestBusiness) {
  const base = ownerBase(b.slug)
  const icon192 = { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }
  return {
    // A stable id per business: two venues installed on one phone are two apps, not one overwriting the other.
    id: base,
    name: (String(b.name ?? '').trim() || 'Aria') + ' — Aria',
    short_name: shortName(b.name),
    description: 'Today so far, decisions waiting on you, and Aria — in your pocket.',
    // ARIA-PHONE-1 — the installed app opens on the phone home screen; Today is one tap away in its dock.
    start_url: base + '/phone?source=pwa',
    // '/' (not /owner/) so the Ask surface a share lands on stays inside the installed app.
    scope: '/',
    display: 'standalone' as const,
    orientation: 'portrait' as const,
    background_color: '#fafafa',
    theme_color: '#0a0a0a',
    categories: ['business', 'productivity'],
    icons: [
      { ...icon192, purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Today so far', short_name: 'Today', description: 'Takings vs a typical day, and what needs you', url: base + '/tile', icons: [icon192] },
      { name: 'Ask Aria', short_name: 'Ask', url: '/dashboard/ask-aria', icons: [icon192] },
      { name: 'Decisions waiting', short_name: 'Decisions', url: base + '/decisions', icons: [icon192] },
    ],
    share_target: {
      action: shareActionPath(b.slug),
      method: 'POST' as const,
      enctype: 'multipart/form-data' as const,
      params: {
        title: 'title',
        text: 'text',
        url: 'url',
        files: [{ name: 'files', accept: [...SHARE_ACCEPT, 'image/*', '.pdf'] }],
      },
    },
  }
}

/** Is this file one the share target keeps? (Type by MIME, or by extension when the phone sends none.) */
export function acceptableShare(file: { name?: string; type?: string; size?: number }): boolean {
  const size = Number(file.size ?? 0)
  if (!(size > 0) || size > SHARE_MAX_BYTES) return false
  const t = String(file.type ?? '').toLowerCase()
  if (t.startsWith('image/') || t === 'application/pdf') return true
  return /\.(jpe?g|png|webp|heic|heif|pdf)$/i.test(String(file.name ?? ''))
}

/**
 * Where a share lands: the Ask surface with the saved files attached and the shared words in the
 * composer — NOT sent. The owner reads it and presses send (nothing goes to a model on its own).
 */
export function askLandingUrl(fileIds: string[], text: string): string {
  const p = new URLSearchParams()
  const ids = fileIds.filter(id => /^[0-9a-f-]{36}$/i.test(id)).slice(0, SHARE_MAX_FILES)
  if (ids.length) p.set('attach', ids.join(','))
  const t = String(text ?? '').trim().slice(0, 1000)
  if (t) p.set('draft', t)
  const qs = p.toString()
  return '/dashboard/ask-aria' + (qs ? '?' + qs : '')
}

/** title + text + url from the share sheet, as one draft line (duplicates dropped). */
export function sharedText(parts: { title?: string | null; text?: string | null; url?: string | null }): string {
  const out: string[] = []
  for (const v of [parts.title, parts.text, parts.url]) {
    const s = String(v ?? '').trim()
    if (s && !out.some(o => o.includes(s))) out.push(s)
  }
  return out.join(' — ').slice(0, 1000)
}
