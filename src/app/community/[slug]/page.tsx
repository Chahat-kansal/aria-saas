'use client'
import { ShopLogo } from '@/components/brand/ShopLogo'
import { useState, useEffect, useCallback } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { BadgeCheck, ExternalLink, Bell, BellOff, EyeOff, Eye, Loader2, Compass, Share2, X, Phone, MapPin } from 'lucide-react'
import { PALETTE, BORDER, RADIUS, MAX_W } from '../theme'
import { typeInfo } from '@/lib/industry/business-type'
import { shopWords } from '@/lib/public/shop-words'
import { PUBLIC_ORIGIN } from '@/lib/public/site-url'
import { MemberStatusCard, type YourStatus } from '../MemberStatusCard'
import { LoopExplainerBanner } from '../LoopExplainerBanner'
import { LeaderboardEntryCard } from '../LeaderboardEntryCard'

// CX-CLARITY-1 — the café page IS the real home now (see /community/page.tsx's café-first entry
// logic). This is the same business-scoped profile+feed that used to live at
// /community/businesses/[id] (moved here so it can be addressed by slug) — reused wholesale, not
// rebuilt, plus the comprehension layer this sprint adds: MemberStatusCard, the loop explainer, the
// leaderboard entry card, and a real empty-feed explainer instead of a blank "no posts yet."

interface BusinessProfile {
  id: string
  slug?: string | null
  google_review_link?: string | null
  google_business_url?: string | null
  name: string
  industry: string | null
  city: string | null
  suburb: string | null
  logo_url: string | null
  website: string | null
  community_verified: boolean | null
  community_bio: string | null
  community_cover_url: string | null
  phone: string | null
  address: string | null
  email: string | null
}
interface ProfileStats { followers: number; post_count: number; b2b_followers: number; rating?: number | null }
interface StoryHighlight { id: string; title: string; cover_url: string | null; post_ids: string[]; display_order: number }
interface ExistingFollow { consent_marketing: boolean; notifications_on: boolean; is_hidden: boolean }
interface RecentPost {
  id: string; post_type: string; title: string | null; body: string | null
  media_urls: string[]; media_type: string | null; published_at: string | null
  is_story: boolean; expires_at: string | null
}
interface ProfileResponse {
  business: BusinessProfile
  stats: ProfileStats
  recent_posts: RecentPost[]
  highlights: StoryHighlight[]
  b2b_following: Array<{ id: string; name: string | null; logo_url: string | null }>
  your_status: YourStatus | null
  banner_dismissed: boolean
  rewards_open?: boolean | null
  pulse?: 'busier' | 'usual' | 'quieter' | null
}

/** M194 — the words for lib/community/shop-pulse.ts, which is server only. */
const PULSE = { busier: 'Busier than usual right now', usual: 'About as busy as usual right now', quieter: 'Quieter than usual right now' }

function safeHostname(url: string | null): string | null {
  if (!url) return null
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return null }
}

export default function CafePage() {
  const params = useParams<{ slug: string }>()
  const slug = params.slug

  const [profile, setProfile] = useState<ProfileResponse | null>(null)
  const [existing, setExisting] = useState<ExistingFollow | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [tab, setTab] = useState<'posts' | 'reels' | 'menu' | 'reviews'>('posts')
  const [reels, setReels] = useState<Array<{ id: string; video_url: string | null; thumbnail_url: string | null; title: string | null }> | null>(null)
  const [busy, setBusy] = useState(false)
  const [showFollowPanel, setShowFollowPanel] = useState(false)
  const [consentMarketing, setConsentMarketing] = useState(false)
  const [notificationsOn, setNotificationsOn] = useState(true)
  const [nickname, setNickname] = useState('')
  const [accountLinked, setAccountLinked] = useState(false)
  const [showVerifyNudge, setShowVerifyNudge] = useState(false)
  const [note, setNote] = useState('')

  // This button had no action at all.
  async function share() {
    const url = PUBLIC_ORIGIN + '/community/' + slug
    try {
      if (navigator.share) { await navigator.share({ title: profile?.business.name ?? 'Shop', url }); return }
      await navigator.clipboard.writeText(url)
      setNote('Link copied.')
    } catch { /* the share sheet was closed */ }
  }

  const load = useCallback(async () => {
    if (!slug) return
    try {
      const [pRes, fRes, linkRes] = await Promise.all([
        fetch('/api/community/businesses/' + slug + '/profile').then(r => r.ok ? r.json() : null).catch(() => null),
        fetch('/api/community/follows').then(r => r.json()).catch(() => ({ follows: [] })),
        fetch('/api/community/account-link').then(r => r.ok ? r.json() : null).catch(() => null),
      ])
      setAccountLinked(!!(linkRes?.linked || linkRes?.has_auth))
      if (!pRes || !pRes.business) { setNotFound(true); setLoading(false); return }
      setProfile(pRes)
      const f = (fRes.follows ?? []).find((x: { business_id: string }) => x.business_id === pRes.business.id)
      if (f) {
        setExisting({ consent_marketing: f.consent_marketing, notifications_on: f.notifications_on, is_hidden: f.is_hidden })
        setConsentMarketing(f.consent_marketing)
        setNotificationsOn(f.notifications_on)
      } else setExisting(null)
    } catch (e) { console.error(e) }
    setLoading(false)
  }, [slug])

  useEffect(() => { load() }, [load])

  // CX-1-P3: lazy-load this business's reels the first time the Reels tab is opened.
  useEffect(() => {
    if (tab === 'reels' && reels === null && profile?.business.id) {
      fetch('/api/community/reels?business_id=' + profile.business.id).then(r => r.ok ? r.json() : { reels: [] })
        .then(d => setReels(d.reels ?? [])).catch(() => setReels([]))
    }
  }, [tab, reels, profile?.business.id])

  async function follow() {
    if (!profile) return
    setBusy(true); setNote('')
    const res = await fetch('/api/community/follows', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ business_id: profile.business.id, consent_marketing: consentMarketing, notifications_on: notificationsOn, nickname: nickname || undefined }),
    }).catch(() => null)
    setShowFollowPanel(false); setBusy(false)
    if (!res?.ok) { setNote('You are not following this shop yet: that could not be saved. Please try again.'); return }
    if (!accountLinked) setShowVerifyNudge(true)
    load()
  }
  async function unfollow() {
    if (!profile) return
    if (!confirm('Unfollow ' + (profile.business.name ?? 'this shop') + '?')) return
    setBusy(true)
    const res = await fetch('/api/community/follows?business_id=' + profile.business.id, { method: 'DELETE' }).catch(() => null)
    setBusy(false)
    if (!res?.ok) { setNote('You still follow this shop: that could not be saved. Please try again.'); return }
    load()
  }
  async function togglePref(key: 'notifications_on' | 'is_hidden', value: boolean) {
    if (!existing || !profile) return
    setExisting(prev => prev ? { ...prev, [key]: value } : prev)
    const before = existing[key]
    const res = await fetch('/api/community/follows', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ business_id: profile.business.id, [key]: value }),
    }).catch(() => null)
    if (!res?.ok) { setExisting(prev => prev ? { ...prev, [key]: before } : prev); setNote('That could not be saved. Please try again.') }
  }

  if (loading) {
    return (
      <main style={{ maxWidth: MAX_W, margin: '0 auto', padding: 16 }}>
        <div style={{ height: 96, background: PALETTE.surfaceAlt, borderRadius: RADIUS.lg, marginBottom: 40 }} />
        <div style={{ height: 18, width: '50%', background: PALETTE.surfaceAlt, borderRadius: 4 }} />
      </main>
    )
  }
  if (notFound || !profile) {
    return (
      <main style={{ maxWidth: MAX_W, margin: '0 auto', padding: '60px 20px', textAlign: 'center' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em' }}>shop not found</h1>
        <p style={{ color: PALETTE.inkSoft, marginTop: 8, fontWeight: 500 }}>This shop may have left the network.</p>
        <Link href="/community/discover" style={{ display: 'inline-block', marginTop: 20, color: PALETTE.ink, fontWeight: 700 }}>← discover shops</Link>
      </main>
    )
  }

  const biz = profile.business
  const stats = profile.stats
  const host = safeHostname(biz.website)
  const words = shopWords(biz.industry)
  const tagline = `${biz.industry ? typeInfo(biz.industry).phrase : 'a local shop'}${biz.suburb || biz.city ? ' in ' + (biz.suburb ?? biz.city) : ''}`
  const ratingDisplay = stats.rating != null ? Number(stats.rating).toFixed(1) : '—'
  const fmtK = (n: number) => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n)

  return (
    <main style={{ maxWidth: MAX_W, margin: '0 auto', padding: '12px 16px 24px' }}>
      {/* Top bar — Discover link (nothing deleted, just a new path back to the global feed) + menu */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <Link href="/community/discover" prefetch={false} aria-label="Discover" style={iconRound}>
          <Compass size={16} color={PALETTE.ink} />
        </Link>
        <button aria-label="Share this shop" onClick={share} style={{ ...iconRound, cursor: 'pointer' }}>
          <Share2 size={16} color={PALETTE.ink} />
        </button>
      </div>

      {note && <p role="status" style={{ fontSize: 13, fontWeight: 600, color: PALETTE.ink, background: PALETTE.surfaceAlt, borderRadius: RADIUS.md, padding: '10px 14px', margin: '0 0 12px' }}>{note}</p>}

      {(profile.your_status || profile.rewards_open !== false) && <LoopExplainerBanner slug={slug} businessName={biz.name} linked={!!profile.your_status} initialDismissed={profile.banner_dismissed} />}

      {showVerifyNudge && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: PALETTE.surface, border: BORDER, borderRadius: RADIUS.lg, padding: '12px 14px', marginBottom: 12 }}>
          <span style={{ fontSize: 18, flexShrink: 0 }}>🔔</span>
          <p style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, color: PALETTE.ink, margin: 0, lineHeight: 1.4 }}>
            Following {biz.name}! <Link href="/community/me" style={{ color: PALETTE.ink, fontWeight: 800, textDecoration: 'underline' }}>Verify your account</Link> to get notified when they post.
          </p>
          <button onClick={() => setShowVerifyNudge(false)} aria-label="Dismiss"
            style={{ background: 'transparent', border: 'none', color: PALETTE.inkSoft, cursor: 'pointer', fontSize: 18, padding: 4, lineHeight: 1, flexShrink: 0 }}>×</button>
        </div>
      )}

      {/* Hero banner */}
      <div style={{
        position: 'relative', height: 96, borderRadius: RADIUS.lg, overflow: 'hidden',
        border: BORDER,
        background: biz.community_cover_url
          ? `url(${biz.community_cover_url}) center/cover`
          : `radial-gradient(120% 120% at 20% 10%, ${PALETTE.accent}55, transparent 55%), ${PALETTE.ink}`,
      }}>
        <span style={{ position: 'absolute', left: 84, right: 12, top: 12, textAlign: 'right', fontSize: 11, fontWeight: 700, color: PALETTE.surface, letterSpacing: '-0.01em' }}>
          {tagline}
        </span>
      </div>

      {/* Avatar + follow/message — overlap hero by -32px */}
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: -32, padding: '0 4px', position: 'relative', zIndex: 2 }}>
        <ShopLogo src={biz.logo_url} name={biz.name} size={64} style={{ borderRadius: RADIUS.lg, border: `3px solid ${PALETTE.surface}` }} />
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {existing ? (
            <button onClick={() => togglePref('notifications_on', !existing.notifications_on)} style={existing.notifications_on ? limePill : whitePill}>
              {existing.notifications_on ? <><Bell size={13} /> following</> : <><BellOff size={13} /> muted</>}
            </button>
          ) : (
            <button onClick={() => setShowFollowPanel(true)} disabled={busy} style={limePill}>+ follow</button>
          )}
          <Link href={`/community/dm/${biz.id}`} prefetch={false} style={whitePill}>message</Link>
        </div>
      </div>

      {/* Name + tagline + bio */}
      <div style={{ marginTop: 12 }}>
        <h1 style={{ fontSize: 18, fontWeight: 700, letterSpacing: '-0.03em', margin: 0, display: 'flex', alignItems: 'center', gap: 6, color: PALETTE.ink }}>
          {(biz.name ?? '').toLowerCase()}
          {biz.community_verified && <BadgeCheck size={16} color={PALETTE.ink} />}
        </h1>
        <p style={{ fontSize: 12, fontWeight: 500, color: PALETTE.inkSoft, margin: '4px 0 0' }}>{tagline}</p>
        {profile.pulse && <p style={{ fontSize: 13, fontWeight: 600, color: PALETTE.ink, margin: '8px 0 0' }}>{PULSE[profile.pulse]}</p>}
        {biz.community_bio && (
          <p style={{ fontSize: 12, fontWeight: 500, color: PALETTE.ink, margin: '8px 0 0', lineHeight: 1.5, opacity: 0.85, whiteSpace: 'pre-wrap' }}>{biz.community_bio}</p>
        )}
      </div>

      {((biz.website && host) || biz.phone || biz.address) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
          {biz.website && host && (
            <a href={biz.website} target="_blank" rel="noopener noreferrer" style={contactPill}>
              <ExternalLink size={13} style={{ flexShrink: 0 }} /> {host}
            </a>
          )}
          {biz.phone && (
            <a href={`tel:${biz.phone.replace(/\s+/g, '')}`} style={contactPill}>
              <Phone size={13} style={{ flexShrink: 0 }} /> {biz.phone}
            </a>
          )}
          {biz.address && (
            <a href={`https://maps.google.com/?q=${encodeURIComponent([biz.address, biz.suburb, biz.city].filter(Boolean).join(', '))}`}
              target="_blank" rel="noopener noreferrer" style={contactPill}>
              <MapPin size={13} style={{ flexShrink: 0 }} /> {biz.address}
            </a>
          )}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 16 }}>
        <StatCard value={fmtK(stats.followers)} label="followers" />
        <StatCard value={ratingDisplay} label="★ rating" lime />
        <StatCard value={fmtK(stats.post_count)} label="posts" />
      </div>

      {/* CX-CLARITY-1 — the comprehension anchor, on every business-scoped screen. */}
      {(profile.your_status || profile.rewards_open !== false) && <MemberStatusCard yourStatus={profile.your_status} slug={slug} businessName={biz.name} />}

      {/* CX-CLARITY-1 — makes the leaderboard findable instead of an unfindable sub-route. */}
      <LeaderboardEntryCard slug={slug} />

      {profile.highlights && profile.highlights.length > 0 && (
        <div className="community-hide-scroll" style={{ display: 'flex', gap: 14, overflowX: 'auto', marginTop: 16, paddingBottom: 2 }}>
          {profile.highlights.map(h => {
            const circle = (
              <div style={{
                width: 64, height: 64, borderRadius: '50%', flexShrink: 0,
                background: h.cover_url ? `url(${h.cover_url}) center/cover` : PALETTE.accent,
                border: `1.5px solid ${PALETTE.ink}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: PALETTE.ink, fontWeight: 800, fontSize: 22,
              }}>
                {!h.cover_url && (h.title?.[0]?.toUpperCase() ?? '★')}
              </div>
            )
            const label = (
              <span style={{ fontSize: 11, fontWeight: 600, color: PALETTE.ink, marginTop: 5, maxWidth: 64, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'center' }}>{h.title}</span>
            )
            const inner = (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 64, flexShrink: 0 }}>
                {circle}{label}
              </div>
            )
            return h.post_ids && h.post_ids.length > 0
              ? <Link key={h.id} href={`/community/posts/${h.post_ids[0]}`} prefetch={false} style={{ textDecoration: 'none' }}>{inner}</Link>
              : <div key={h.id}>{inner}</div>
          })}
        </div>
      )}

      <div style={{ display: 'flex', gap: 24, marginTop: 18, borderBottom: `1.5px solid ${PALETTE.surfaceAlt}` }}>
        {(['posts', 'reels', 'menu', 'reviews'] as const).map(t => {
          const active = tab === t
          return (
            <button key={t} onClick={() => setTab(t)} style={{
              background: 'transparent', border: 'none', cursor: 'pointer',
              padding: '12px 0', minHeight: 44, fontSize: 14, fontWeight: 700, letterSpacing: '-0.01em',
              color: active ? PALETTE.ink : PALETTE.inkSoft,
              borderBottom: active ? `2px solid ${PALETTE.ink}` : '2px solid transparent',
              marginBottom: -1.5, fontFamily: 'inherit',
            }}>{t === 'menu' ? words.list.toLowerCase() : t}</button>
          )
        })}
      </div>

      <div style={{ marginTop: 14 }}>
        {tab === 'posts' ? (
          profile.recent_posts.length === 0 ? (
            // CX-CLARITY-1 — cold-start comprehension: an empty café community still explains
            // itself instead of a blank "no posts yet." The leaderboard/status cards above already
            // cover the loop; this just reinforces it in the feed slot itself.
            <div style={{ textAlign: 'center', padding: 28 }}>
              <p style={{ fontSize: 13, fontWeight: 700, color: PALETTE.ink, margin: '0 0 6px' }}>No posts yet</p>
              <p style={{ fontSize: 12, color: PALETTE.inkSoft, lineHeight: 1.5, maxWidth: 320, margin: '0 auto' }}>
                {'Follow ' + (biz.name ?? 'this shop') + ' to see the first one.'}
              </p>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
              {profile.recent_posts.map(p => {
                const media = p.media_urls?.[0]
                return (
                  <Link key={p.id} href={'/community/posts/' + p.id} prefetch={false} style={{ display: 'block', position: 'relative', aspectRatio: '1', borderRadius: 9, overflow: 'hidden', background: PALETTE.ink, border: BORDER }}>
                    {media ? (
                      (p.media_type === 'video' || p.media_type === 'reel')
                        ? <video src={media} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        // eslint-disable-next-line @next/next/no-img-element
                        : <img src={media} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: PALETTE.accent, fontSize: 11, fontWeight: 600, padding: 6, textAlign: 'center', lineHeight: 1.3 }}>
                        {(p.title ?? p.body ?? '').slice(0, 36)}
                      </div>
                    )}
                  </Link>
                )
              })}
            </div>
          )
        ) : tab === 'reels' ? (
          reels === null ? (
            <p style={{ fontSize: 12, color: PALETTE.inkSoft, textAlign: 'center', padding: 28, fontWeight: 500 }}>loading reels…</p>
          ) : reels.length === 0 ? (
            <p style={{ fontSize: 12, color: PALETTE.inkSoft, textAlign: 'center', padding: 28, fontWeight: 500 }}>No reels yet.</p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
              {reels.map(r => (
                <Link key={r.id} href={'/community/posts/' + r.id} prefetch={false} style={{ display: 'block', position: 'relative', aspectRatio: '9/16', borderRadius: 9, overflow: 'hidden', background: PALETTE.ink, border: BORDER }}>
                  {r.video_url ? (
                    <video src={r.video_url} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : r.thumbnail_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={r.thumbnail_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: PALETTE.accent, fontSize: 11, fontWeight: 600, padding: 6, textAlign: 'center', lineHeight: 1.3 }}>{(r.title ?? '').slice(0, 36)}</div>
                  )}
                  <span style={{ position: 'absolute', bottom: 6, right: 6, color: '#fff', fontSize: 13, textShadow: '0 1px 3px rgba(0,0,0,0.6)' }}>▶</span>
                </Link>
              ))}
            </div>
          )
        ) : tab === 'menu' ? (
          <div style={{ textAlign: 'center', padding: 28 }}>
            <p style={{ fontSize: 13, fontWeight: 700, letterSpacing: '-0.01em', margin: 0 }}>see what they sell</p>
            <a href={`/${biz.slug ?? slug}/menu`} style={{ ...limePill, display: 'inline-flex', marginTop: 12 }}>{words.food ? 'see the menu →' : 'see the shop →'}</a>
            <div><Link href={`/community/market`} prefetch={false} style={{ ...whitePill, display: 'inline-flex', marginTop: 10 }}>browse marketplace →</Link></div>
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: 28 }}>
            <p style={{ fontSize: 13, fontWeight: 700, margin: 0, color: PALETTE.ink }}>{stats.rating != null ? `${ratingDisplay} stars on Google` : 'No rating yet'}</p>
            {(biz.google_business_url || biz.google_review_link) && (
              <a href={(biz.google_business_url || biz.google_review_link)!} target="_blank" rel="noopener noreferrer" style={{ ...limePill, display: 'inline-flex', marginTop: 12 }}>reviews on Google →</a>
            )}
          </div>
        )}
      </div>

      {existing && (
        <div style={{ marginTop: 20, paddingTop: 16, borderTop: `1.5px solid ${PALETTE.surfaceAlt}`, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button onClick={() => togglePref('is_hidden', !existing.is_hidden)} style={whitePill}>
            {existing.is_hidden ? <><Eye size={13} /> unhide posts</> : <><EyeOff size={13} /> hide posts</>}
          </button>
          <button onClick={unfollow} disabled={busy} style={{ ...whitePill, color: PALETTE.live, borderColor: PALETTE.live }}>unfollow</button>
        </div>
      )}

      {showFollowPanel && (
        <div onClick={() => setShowFollowPanel(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(10,10,10,0.45)', zIndex: 60, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: PALETTE.surface, width: '100%', maxWidth: MAX_W, borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl, border: BORDER, borderBottom: 'none', padding: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <p style={{ fontSize: 15, fontWeight: 700, letterSpacing: '-0.02em', margin: 0 }}>follow {(biz.name ?? '').toLowerCase()}</p>
              <button onClick={() => setShowFollowPanel(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 4 }}><X size={18} color={PALETTE.ink} /></button>
            </div>
            <p style={{ fontSize: 11, fontWeight: 500, color: PALETTE.inkSoft, margin: '0 0 14px', lineHeight: 1.5 }}>
              Per-shop consent — following {(biz.name ?? 'them').toLowerCase()} does NOT let other shops contact you.
            </p>
            <ConsentRow label="see their posts in my feed" sub="always on" value locked />
            <ConsentRow label="notify me when they post" sub="browser notifications — off anytime" value={notificationsOn} onChange={setNotificationsOn} />
            <ConsentRow label="marketing offers" sub="opt in to promos" value={consentMarketing} onChange={setConsentMarketing} />
            <input value={nickname} onChange={e => setNickname(e.target.value)} placeholder="nickname (optional)" maxLength={40}
              style={{ width: '100%', padding: '11px 14px', borderRadius: RADIUS.md, background: PALETTE.surfaceAlt, border: BORDER, color: PALETTE.ink, fontSize: 16, outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit', fontWeight: 500, margin: '12px 0' }} />
            <button onClick={follow} disabled={busy} style={{ ...limePill, width: '100%', justifyContent: 'center', minHeight: 46, fontSize: 14 }}>
              {busy ? <Loader2 size={15} className="community-spin" /> : '+ follow'}
            </button>
          </div>
        </div>
      )}
    </main>
  )
}

function StatCard({ value, label, lime }: { value: string; label: string; lime?: boolean }) {
  return (
    <div style={{
      background: lime ? PALETTE.accent : PALETTE.surfaceAlt,
      border: lime ? BORDER : 'none',
      borderRadius: 12, padding: '9px 7px', textAlign: 'center',
    }}>
      <p style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-0.03em', margin: 0, color: PALETTE.ink }}>{value}</p>
      <p style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', color: lime ? PALETTE.ink : PALETTE.inkSoft, margin: '3px 0 0' }}>{label}</p>
    </div>
  )
}

function ConsentRow({ label, sub, value, onChange, locked }: { label: string; sub: string; value: boolean; onChange?: (v: boolean) => void; locked?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', minHeight: 50 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: 13, fontWeight: 600, margin: 0, color: PALETTE.ink }}>{label}</p>
        <p style={{ fontSize: 12, fontWeight: 500, color: PALETTE.inkSoft, margin: '2px 0 0' }}>{sub}</p>
      </div>
      <button type="button" role="switch" aria-checked={value} aria-label={label} disabled={locked}
        onClick={() => onChange?.(!value)}
        style={{ position: 'relative', width: 42, height: 24, borderRadius: 24, background: value ? PALETTE.accent : PALETTE.surfaceAlt, border: BORDER, cursor: locked ? 'default' : 'pointer', flexShrink: 0, opacity: locked ? 0.6 : 1 }}>
        <span style={{ position: 'absolute', top: 1.5, left: value ? 20 : 2, width: 18, height: 18, borderRadius: '50%', background: PALETTE.ink, transition: 'left 180ms' }} />
      </button>
    </div>
  )
}

const iconRound: React.CSSProperties = {
  width: 44, height: 44, borderRadius: '50%', border: BORDER, background: PALETTE.surface,
  display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', cursor: 'pointer',
}
const limePill: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 5,
  background: PALETTE.accent, color: PALETTE.ink, border: BORDER, borderRadius: RADIUS.pill,
  fontSize: 12, fontWeight: 700, padding: '8px 16px', cursor: 'pointer', minHeight: 44, textDecoration: 'none', fontFamily: 'inherit',
}
const whitePill: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 5,
  background: PALETTE.surface, color: PALETTE.ink, border: BORDER, borderRadius: RADIUS.pill,
  fontSize: 12, fontWeight: 700, padding: '8px 16px', cursor: 'pointer', minHeight: 44, textDecoration: 'none', fontFamily: 'inherit',
}
const contactPill: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 6,
  background: PALETTE.surface, color: PALETTE.ink, border: BORDER, borderRadius: RADIUS.pill,
  fontSize: 11, fontWeight: 700, padding: '7px 13px', cursor: 'pointer', minHeight: 44, textDecoration: 'none', fontFamily: 'inherit',
  maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
}
