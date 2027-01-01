export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * MS-BRAND — the picture a shared link shows when the shop has no logo: its own name, in type. It used to be Aria's
 * advert. Only a real shop's saved name is ever drawn, never words from the address.
 */
import { ImageResponse } from 'next/og'
import { initials } from '@/lib/brand/brand'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'

export async function GET(req: Request, { params }: { params: { shop: string } }) {
  const bid = await resolveBusinessId(supabaseAdmin, decodeURIComponent(params.shop))
  const { data: biz, error } = bid
    ? await supabaseAdmin.from('businesses').select('name, suburb, city').eq('id', bid).eq('is_active', true).maybeSingle()
    : { data: null, error: null }
  if (error) { console.error('[share-card] shop unread:', error.message); return new Response('Not available', { status: 503 }) }
  const name = String(biz?.name ?? '').trim().slice(0, 80)
  if (!name) return new Response('Not found', { status: 404 })
  if (new URL(req.url).searchParams.get('as') === 'icon') return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0a0a0a', color: '#ffffff', fontSize: 230 }}>{initials(name) || [...name][0]}</div>,
    { width: 512, height: 512, headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } },
  )
  const place = String(biz?.suburb || biz?.city || '').trim()
  const size = name.length > 44 ? 72 : name.length > 24 ? 96 : 128
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 80, background: '#FAF8F3', color: '#0a0a0a', textAlign: 'center' }}>
      <div style={{ display: 'flex', fontSize: size, lineHeight: 1.08, letterSpacing: -2, textAlign: 'center', justifyContent: 'center' }}>{name}</div>
      {place ? <div style={{ display: 'flex', marginTop: 28, fontSize: 36, color: '#5b5b55' }}>{place}</div> : null}
    </div>,
    { width: 1200, height: 630, headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } },
  )
}
