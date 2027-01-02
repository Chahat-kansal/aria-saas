'use client'
/** M208 — the visiting half of a shop's home page: open now and what to do next at the top, photos, reviews, hours and address below. Nothing on file = nothing shown. */
import { CalendarDays, MapPin, Phone, Star, UtensilsCrossed, ShoppingBag, type LucideIcon } from 'lucide-react'
import type { HomeFacts } from '@/lib/public/home-facts'
import { useVenue } from '@/components/public/venue'

const INK = '#0a0a0a', MUTED = '#5a6070', FD = "var(--font-display, 'Cormorant'), Georgia, serif", FB = "var(--font-body, 'Outfit'), system-ui, sans-serif"
const h2: React.CSSProperties = { fontFamily: FD, fontStyle: 'italic', fontSize: 22, fontWeight: 600, margin: '0 0 12px', color: INK }, box: React.CSSProperties = { background: '#fff', borderRadius: 18, padding: 16, boxShadow: '0 2px 10px rgba(0,0,0,0.05)' }, part: React.CSSProperties = { padding: '0 18px', marginBottom: 22 }

export function HomeTop({ facts: f, slug, bookingSlug, onTrack }: { facts: HomeFacts; slug: string; bookingSlug: string | null; onTrack: (t: string) => void }) {
  const { words } = useVenue()
  const act: Array<{ key: string; label: string; href: string; Icon: LucideIcon; out?: boolean }> = [{ key: 'menu', label: words.list, href: `/${slug}/menu`, Icon: words.food ? UtensilsCrossed : ShoppingBag }]
  if (bookingSlug) act.push({ key: 'booking', label: 'Book', href: '/book/' + bookingSlug, Icon: CalendarDays })
  if (f.mapsUrl) act.push({ key: 'directions', label: 'Directions', href: f.mapsUrl, Icon: MapPin, out: true })
  if (f.phone) act.push({ key: 'call', label: 'Call', href: 'tel:' + f.phone.replace(/[^\d+]/g, ''), Icon: Phone })
  return (
    <section aria-label="Visit" data-home-top style={{ ...part, marginBottom: 24 }}>
      {f.status.label && <p style={{ fontFamily: FB, fontSize: 17, fontWeight: 700, color: INK, margin: 0, lineHeight: 1.3 }}>
        <span aria-hidden style={{ display: 'inline-block', width: 9, height: 9, borderRadius: '50%', background: f.status.state === 'open' ? '#1f8a4c' : '#a33a2a', marginRight: 8, verticalAlign: '1px' }} />{f.status.label}</p>}
      {f.address && <p style={{ fontFamily: FB, fontSize: 15, color: MUTED, margin: '4px 0 0', lineHeight: 1.4 }}>{f.address}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${act.length}, minmax(0, 1fr))`, gap: 8, marginTop: f.status.label || f.address ? 14 : 0 }}>
        {act.map((a, i) => (
          <a key={a.key} className="cx-focus" href={a.href} {...(a.out ? { target: '_blank', rel: 'noopener noreferrer' } : {})} onClick={() => { if (a.key === 'booking') onTrack('booking') }}
            style={{ minHeight: 64, borderRadius: 16, background: i ? '#fff' : INK, color: i ? INK : '#fff', boxShadow: '0 2px 10px rgba(0,0,0,0.06)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 5, textDecoration: 'none', fontFamily: FB, fontSize: 14, fontWeight: 600 }}>
            <a.Icon size={19} strokeWidth={1.6} aria-hidden />{a.label}
          </a>
        ))}
      </div>
      {bookingSlug && !!f.tables?.length && <p data-tables style={{ fontFamily: FB, fontSize: 15, color: INK, margin: '12px 0 0', lineHeight: 1.5 }}>A table for 2 is free today at {f.tables.length > 1 ? f.tables.slice(0, -1).join(', ') + ' and ' + f.tables[f.tables.length - 1] : f.tables[0]}.</p>}
    </section>
  )
}

export function HomePhotos({ photos, name }: { photos: string[]; name: string }) {
  if (photos.length < 2) return null
  return (
    <section aria-label="Photos" style={{ marginBottom: 22 }}>
      <h2 style={{ ...h2, padding: '0 18px' }}>Photos</h2>
      <div className="cx-hscroll" tabIndex={0} role="group" aria-label={'Photos from ' + name} style={{ display: 'flex', gap: 10, overflowX: 'auto', padding: '0 18px 4px', scrollbarWidth: 'none' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photos.map(u => <img key={u} src={u} alt={'From ' + name} loading="lazy" decoding="async" width={200} height={200} style={{ width: 200, height: 200, objectFit: 'cover', borderRadius: 16, flexShrink: 0, background: '#e6e0d2' }} onError={e => { e.currentTarget.style.display = 'none' }} />)}
      </div>
    </section>
  )
}

const stars = (n: number) => <span role="img" aria-label={`${n} out of 5`} style={{ display: 'inline-flex', gap: 2 }}>{[1, 2, 3, 4, 5].map(i => <Star key={i} aria-hidden size={14} strokeWidth={1.5} fill={i <= Math.round(n) ? INK : 'none'} />)}</span>
export function HomeReviews({ facts: f, url }: { facts: HomeFacts; url: string | null }) {
  if (!f.rating && !f.reviews.length) return null
  return (
    <section aria-label="Reviews" style={part}>
      <h2 style={h2}>Reviews on Google</h2>
      {f.rating && <p style={{ fontFamily: FB, fontSize: 15, color: INK, margin: '0 0 12px' }}><strong>{f.rating.average.toFixed(1)}</strong> out of 5 from {f.rating.count} {f.rating.count === 1 ? 'review' : 'reviews'}{f.rating.read ? <span style={{ color: MUTED }}>, as of {f.rating.read}</span> : null}</p>}
      <div style={{ display: 'grid', gap: 10 }}>
        {f.reviews.map((r, i) => (
          <figure key={i} style={{ ...box, margin: 0 }}>
            {stars(r.rating)}
            <blockquote style={{ margin: '8px 0', fontFamily: FB, fontSize: 15, lineHeight: 1.5, color: INK }}>{r.text}</blockquote>
            <figcaption style={{ fontFamily: FB, fontSize: 13, color: MUTED }}>{r.name}{r.when ? ', ' + r.when : ''}</figcaption>
          </figure>
        ))}
      </div>
      {!!f.reviews.length && <p style={{ fontFamily: FB, fontSize: 13, color: MUTED, margin: '10px 0 0' }}>The newest with words, not picked by the shop.{url && <> <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: INK, display: 'inline-block', padding: '8px 0' }}>See them on Google</a></>}</p>}
    </section>
  )
}

export function HomeHours({ facts: f }: { facts: HomeFacts }) {
  if (!f.hours.length) return null
  return (
    <section aria-label="Opening hours" style={part}>
      <h2 style={h2}>Opening hours</h2>
      <dl style={{ ...box, margin: 0, display: 'grid', gridTemplateColumns: '1fr auto', rowGap: 10, fontFamily: FB, fontSize: 15, color: INK }}>
        {f.hours.map(h => { const on = h.day === f.today, w = on ? 700 : 400; return [<dt key={h.name} style={{ fontWeight: w }}>{h.name}{on ? ' (today)' : ''}</dt>, <dd key={h.name + 't'} style={{ margin: 0, fontWeight: w, fontVariantNumeric: 'tabular-nums' }}>{h.text}</dd>] })}
      </dl>
      <p style={{ fontFamily: FB, fontSize: 13, color: MUTED, margin: '10px 0 0' }}>Hours can differ on public holidays.</p>
    </section>
  )
}
