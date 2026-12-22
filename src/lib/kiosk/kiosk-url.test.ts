import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// FIX-ROUND-5 P3 — the poster QR must start a real in-store session, through the SAME redeem path the
// working flow uses (welcome ?t= → /api/public/instore/session → validateToken → signed cookie).

const BIZ = 'ff5055a0-c351-4ada-817a-1804961035f3'
const LIVE = 'live-token-abc_123'

vi.mock('next/headers', () => ({ cookies: () => ({ get: () => undefined }) }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (t: string) => {
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {}
      q.select = () => q
      q.eq = (c: string, v: unknown) => { f[c] = v; return q }
      q.gt = () => q
      q.maybeSingle = async () => ({
        data: t === 'instore_kiosk_tokens' && f.business_id === BIZ && f.token === LIVE && f.active === true ? { id: 'tok-1' } : null,
        error: null,
      })
      return q
    },
  },
}))

import { kioskEntryUrl } from './kiosk-url'

beforeEach(() => { delete process.env.KIOSK_SESSION_SECRET })

describe('kioskEntryUrl', () => {
  it('carries the token, on the same /welcome?t= entry the Share page uses', () => {
    expect(kioskEntryUrl(BIZ, LIVE)).toBe(`https://www.ariaos.site/in-store/${BIZ}/welcome?t=${LIVE}`) // EXTERNAL-1: the www address; the bare one only redirects
  })
  it('no token or no business → null (never the bare URL that lands on "Scan the QR in-store")', () => {
    expect(kioskEntryUrl(BIZ, null)).toBeNull()
    expect(kioskEntryUrl(BIZ, '')).toBeNull()
    expect(kioskEntryUrl(null, LIVE)).toBeNull()
  })
})

describe('scanning the poster QR starts a session (the redeem chain, real route code)', () => {
  // The /welcome page is a .tsx server component (not importable under this vitest config); its first
  // statement is the redeem hop, asserted from source, then the hop is driven through the REAL route.
  const welcome = readFileSync(join(process.cwd(), 'src/app/in-store/[business_id]/welcome/page.tsx'), 'utf8')
  const landing = readFileSync(join(process.cwd(), 'src/app/in-store/[business_id]/page.tsx'), 'utf8')
  it('the /welcome entry redeems ?t= through /api/public/instore/session', () => {
    expect(welcome).toContain("if (t) redirect(`/api/public/instore/session?biz=${encodeURIComponent(biz)}&t=${encodeURIComponent(t)}&next=welcome`)")
    expect(landing).toContain('if (!hasValidKioskSession(biz)) return <ScanLanding old={')
  })
  it('poster URL → session route → validateToken accepts → signed kiosk cookie → kiosk', async () => {
    const scanned = new URL(kioskEntryUrl(BIZ, LIVE)!)
    const [, seg, biz, page] = scanned.pathname.split('/')
    expect([seg, biz, page]).toEqual(['in-store', BIZ, 'welcome'])
    const t = scanned.searchParams.get('t')!
    const hop = `/api/public/instore/session?biz=${encodeURIComponent(biz)}&t=${encodeURIComponent(t)}&next=welcome`
    const { GET } = await import('@/app/api/public/instore/session/route')
    const res = await GET(new Request('https://ariaos.site' + hop), undefined as never)
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe(`https://ariaos.site/in-store/${BIZ}/welcome`)
    expect(res.headers.get('set-cookie') ?? '').toContain(`ariakiosk_${BIZ}=`)
  })
  it('validation is not weakened: a wrong token sets NO cookie', async () => {
    const { GET } = await import('@/app/api/public/instore/session/route')
    const res = await GET(new Request(`https://ariaos.site/api/public/instore/session?biz=${BIZ}&t=forged&next=welcome`), undefined as never)
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(res.headers.get('location')).toBe(`https://ariaos.site/in-store/${BIZ}?old=1`) // EXTERNAL-1: the page says the code is old
  })
  it('the bare URL the poster used to encode has no ?t= — nothing to redeem', () => {
    expect(new URL(`https://ariaos.site/in-store/${BIZ}`).searchParams.get('t')).toBeNull()
  })
})

describe('both dashboards build the kiosk QR from kioskEntryUrl', () => {
  const read = (f: string) => readFileSync(join(process.cwd(), f), 'utf8')
  it('In-store page: QR, poster, URL and Open link all carry the token', () => {
    const s = read('src/app/dashboard/in-store/page.tsx')
    expect(s).toContain("fetch('/api/dashboard/kiosk-share')")
    expect(s).toContain('const url = kioskEntryUrl(bid, kioskToken)')
    expect(s).toContain("const kioskUrl = kioskEntryUrl(bid, kioskToken) ?? ''")
    expect(s).not.toContain('const url = `https://ariaos.site/in-store/${bid}`')
  })
  it('Share page no longer falls back to the token-less URL', () => {
    const s = read('src/app/dashboard/share/page.tsx')
    expect(s).toContain("const kioskUrl = kioskEntryUrl(bid, kioskToken) ?? ''")
    expect(s).not.toContain("/welcome${kioskToken ? `?t=${kioskToken}` : ''}")
  })
})
