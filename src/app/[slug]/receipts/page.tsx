export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** M97e — a signed-in customer's receipts, from this shop and the others they use with the same sign-in. */
import { notFound } from 'next/navigation'
import { ShopLogo } from '@/components/brand/ShopLogo'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { getCxSessionServer } from '@/lib/cx/get-cx-session'
import { myReceipts } from '@/lib/cx/my-receipts'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { CxTabBar } from '../CxTabBar'

export const metadata = { title: 'Your receipts', robots: { index: false, follow: false } }
const INK = '#0a0a0a', MUTED = '#5a6070', FB = "var(--font-body, 'Outfit'), system-ui, sans-serif", FD = "var(--font-display, 'Cormorant'), Georgia, serif"
const button: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, padding: '0 22px', borderRadius: 100, background: '#d9f54e', color: '#2f3a06', fontWeight: 700, fontSize: 15, textDecoration: 'none' }

export default async function ReceiptsPage({ params, searchParams }: { params: { slug: string }; searchParams?: { before?: string } }) {
  const slug = decodeURIComponent(params.slug ?? '').toLowerCase(), bid = slug ? await resolveBusinessId(supabaseAdmin, slug) : null
  if (!bid) notFound()
  const session = await getCxSessionServer(bid), r = session ? await myReceipts(session.identity_id, searchParams?.before ?? null).catch((e: Error) => { console.error('[receipts]', e.message); return null }) : null
  const money = (n: number) => (n < 0 ? '-' : '') + '$' + Math.abs(n).toFixed(2), para: React.CSSProperties = { fontSize: 15, color: MUTED, lineHeight: 1.5, margin: '0 0 18px' }
  return (
    <div style={{ minHeight: '100dvh', background: '#f3efe4', fontFamily: FB, color: INK, paddingBottom: 'calc(104px + env(safe-area-inset-bottom))', maxWidth: '28rem', margin: '0 auto', boxSizing: 'border-box' }}>
      <div style={{ padding: '52px 20px 0' }}>
        <h1 style={{ fontFamily: FD, fontStyle: 'italic', fontSize: 38, margin: '0 0 8px', fontWeight: 400 }}>Receipts</h1>
        {!session ? <><p style={para}>Sign in to see your receipts from every shop you use this way.</p><a href={`/${slug}/onboarding?next=${encodeURIComponent(`/${slug}/receipts`)}`} style={button}>Sign in</a></>
          : !r ? <p role="alert" style={para}>Your receipts could not be read just now. Please try again in a moment.</p>
          : !r.list.length ? <p style={para}>{searchParams?.before ? 'There is nothing older.' : 'No receipts yet. They show here when you give your number or code at the till.'}</p>
          : <>
            <p style={para}>{r.shops > 1 ? `From the ${r.shops} shops where you are a member. ` : ''}Only you can see this list.</p>
            <ul data-receipts style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
              {r.list.map(x => {
                const body = <><ShopLogo src={x.logo} name={x.shop} size={44} round on="#ffffff" />
                  <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 16, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.shop}</span><span style={{ display: 'block', fontSize: 14, color: MUTED, marginTop: 2 }}>{x.day}{x.refund ? ', refund' : ''}{x.href ? '' : '. Ask the shop for a copy'}</span></span>
                  <span style={{ fontSize: 16, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{money(x.amount)}</span></>, card: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, background: '#fff', borderRadius: 18, padding: 14, color: INK, textDecoration: 'none', boxShadow: '0 2px 10px rgba(0,0,0,0.06)' }
                return <li key={x.id}>{x.href ? <a className="cx-focus" href={x.href} style={card}>{body}</a> : <div style={card}>{body}</div>}</li>
              })}
            </ul>
            {r.before && <p style={{ textAlign: 'center', margin: '18px 0 0' }}><a href={`/${slug}/receipts?before=${encodeURIComponent(r.before)}`} style={{ ...button, background: '#fff', color: INK }}>Older</a></p>}
          </>}
      </div>
      <CxTabBar slug={slug} active="home" />
    </div>
  )
}
