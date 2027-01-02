'use client'
/** MS-GUEST — this week's challenge, bring a friend, and other shops nearby, in the shop's own app. Each draws nothing when there is nothing to show. */
import { useEffect, useState, type CSSProperties } from 'react'
import { ChevronRight, Target, Users } from 'lucide-react'
import { ShopLogo } from '@/components/brand/ShopLogo'
import { loadJson } from '@/lib/ui/load-json'
import { kmWords, type NearbyShop, type WeekChallenge } from '@/lib/cx/extras'
import './cx.css'

const INK = '#0a0a0a', MUTED = '#5a6070', FB = "var(--font-body, 'Outfit'), system-ui, sans-serif", FD = "var(--font-display, 'Cormorant'), Georgia, serif"
const card: CSSProperties = { background: '#fff', borderRadius: 18, padding: '14px 16px', boxShadow: '0 2px 10px rgba(0,0,0,0.06)', fontFamily: FB, color: INK }
const Head = ({ children }: { children: string }) => <h2 style={{ fontFamily: FD, fontStyle: 'italic', fontSize: 22, fontWeight: 600, margin: '0 0 12px', color: INK }}>{children}</h2>

/** `refresh` asks the server to bring it up to date (and to set this week's, when there is none yet). Without it, what the page already knew is shown. */
export function WeekChallenges({ slug, initial, refresh = false, link = false }: { slug: string; initial: WeekChallenge[]; refresh?: boolean; link?: boolean }) {
  const [list, setList] = useState(initial)
  useEffect(() => {
    if (!refresh) return
    let on = true
    loadJson<{ challenges?: WeekChallenge[] }>('/api/public/cx/' + encodeURIComponent(slug) + '/challenges').then(d => { if (on && Array.isArray(d.challenges)) setList(d.challenges) }).catch(() => { /* what the page already had stays */ })
    return () => { on = false }
  }, [slug, refresh])
  if (!list.length) return null
  const shown = link ? list.slice(0, 1) : list
  const one = (c: WeekChallenge) => {
    const done = Math.min(c.progress, c.target), ends = c.ends ? new Date(c.ends).toLocaleDateString('en-AU', { weekday: 'long' }) : null
    return <span style={{ flex: 1, minWidth: 0, display: 'block' }}>
      <span style={{ display: 'block', fontSize: 15, fontWeight: 600, lineHeight: 1.3 }}>{c.title}</span>
      <span style={{ display: 'block', fontSize: 13, color: MUTED, margin: '2px 0 10px' }}>{done} of {c.target} done{c.points > 0 ? ` · ${c.points} points when you finish` : ''}{ends ? ` · ends ${ends}` : ''}</span>
      <span role="progressbar" aria-label={c.title} aria-valuemin={0} aria-valuemax={c.target} aria-valuenow={done} style={{ display: 'block', height: 6, borderRadius: 3, background: 'rgba(10,10,10,0.1)', overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: (c.target > 0 ? done / c.target * 100 : 0) + '%', background: '#2D5240' }} /></span>
    </span>
  }
  const line: CSSProperties = { ...card, display: 'flex', alignItems: 'flex-start', gap: 14, textDecoration: 'none' }
  return <section data-week-challenge>
    <Head>{list.length > 1 && !link ? 'This week’s challenges' : 'This week’s challenge'}</Head>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>{shown.map(c => link
      ? <a key={c.id} className="cx-focus" href={'/' + slug + '/rewards'} style={line}><Target size={18} strokeWidth={1.5} aria-hidden style={{ flexShrink: 0, marginTop: 1 }} />{one(c)}</a>
      : <div key={c.id} style={line}><Target size={18} strokeWidth={1.5} aria-hidden style={{ flexShrink: 0, marginTop: 1 }} />{one(c)}</div>)}</div>
  </section>
}

export function BringAFriend({ invite, shop }: { invite: { url: string; you: number; friend: number } | null; shop: string }) {
  const [said, setSaid] = useState('')
  if (!invite) return null
  const share = async () => {
    setSaid('')
    try { if (navigator.share) { await navigator.share({ title: shop, text: 'Join me at ' + shop, url: invite.url }); return } } catch (e) { if ((e as Error).name === 'AbortError') return }
    try { await navigator.clipboard.writeText(invite.url); setSaid('Link copied. Send it to your friend.') } catch { setSaid('Your link: ' + invite.url) }
  }
  const gets = invite.you > 0 && invite.friend > 0 ? `You get ${invite.you} points and they get ${invite.friend}` : invite.you > 0 ? `You get ${invite.you} points` : invite.friend > 0 ? `They get ${invite.friend} points` : ''
  return <section data-bring-friend>
    <Head>Bring a friend</Head>
    <div style={card}>
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}><Users size={18} strokeWidth={1.5} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45 }}>{gets ? gets + ', once they join with your link and buy something for the first time.' : 'Send your link to a friend who has not been here yet.'}</p></div>
      <button className="cx-focus" type="button" onClick={() => void share()} style={{ width: '100%', minHeight: 48, marginTop: 14, borderRadius: 24, border: 'none', background: '#2D5240', color: '#fff', fontFamily: FB, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Share my link</button>
      <p role="status" style={{ margin: said ? '10px 0 0' : 0, fontSize: 13, color: MUTED, overflowWrap: 'anywhere' }}>{said}</p>
    </div>
  </section>
}

export function NearbyShops({ shops }: { shops: NearbyShop[] }) {
  if (!shops.length) return null
  return <section data-nearby>
    <Head>Shops nearby</Head>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>{shops.map(s => <a key={s.slug} className="cx-focus" href={'/' + s.slug} style={{ ...card, display: 'flex', alignItems: 'center', gap: 14, textDecoration: 'none' }}>
      <ShopLogo src={s.logo} name={s.name} size={40} round />
      <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 15, fontWeight: 600, overflowWrap: 'anywhere' }}>{s.name}</span><span style={{ display: 'block', fontSize: 13, color: MUTED, marginTop: 1 }}>{[s.place, s.km === null ? null : kmWords(s.km) + ' away'].filter(Boolean).join(' · ')}</span></span>
      <ChevronRight size={18} strokeWidth={1.5} aria-hidden style={{ flexShrink: 0, color: MUTED }} />
    </a>)}</div>
  </section>
}
