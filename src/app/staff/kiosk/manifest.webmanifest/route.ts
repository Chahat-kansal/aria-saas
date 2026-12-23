import { NextResponse } from 'next/server'

export const dynamic = 'force-static'

const icon = (file: string, size: string, purpose: string) => ({ src: `/icons/${file}`, sizes: size, type: 'image/png', purpose })

// TEAM-2 — the wall tablet installs as its own app: it opens straight on the clock, fills the screen, and turns whichever way the
// tablet hangs (the phone app is upright only). Public and the same for every venue: it names no business.
export function GET() {
  return NextResponse.json({
    id: '/staff/kiosk', name: 'Team clock by Aria', short_name: 'Team clock', description: 'Tap your name to clock in and out.',
    start_url: '/staff/kiosk', scope: '/staff/', display: 'fullscreen', display_override: ['fullscreen', 'standalone'], orientation: 'any', background_color: '#f4f7f5', theme_color: '#2D5240',
    icons: [icon('icon-192.png', '192x192', 'any'), icon('icon-512.png', '512x512', 'any'), icon('icon-maskable-192.png', '192x192', 'maskable'), icon('icon-maskable-512.png', '512x512', 'maskable')],
  }, { headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=3600' } })
}
