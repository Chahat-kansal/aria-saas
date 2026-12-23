import { NextResponse } from 'next/server'

export const dynamic = 'force-static'

const icon = (file: string, size: string, purpose: string) => ({ src: `/icons/${file}`, sizes: size, type: 'image/png', purpose })

// TEAM-1 — public (a browser fetches a manifest without cookies) and the same for every venue: it names no business and no person.
export function GET() {
  return NextResponse.json({
    id: '/staff/portal', name: 'My shifts by Aria', short_name: 'My shifts', description: 'Your roster, clock, hours and messages.',
    start_url: '/staff/portal?source=pwa', scope: '/staff/', display: 'standalone', orientation: 'portrait', background_color: '#f4f7f5', theme_color: '#2D5240',
    icons: [icon('icon-192.png', '192x192', 'any'), icon('icon-512.png', '512x512', 'any'), icon('icon-maskable-192.png', '192x192', 'maskable'), icon('icon-maskable-512.png', '512x512', 'maskable')],
    shortcuts: [{ name: 'My shifts', url: '/staff/portal/schedule' }, { name: 'Wallet', url: '/staff/portal/wallet' }, { name: 'Ask for leave', url: '/staff/portal/leave' }],
  }, { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=3600' } })
}
