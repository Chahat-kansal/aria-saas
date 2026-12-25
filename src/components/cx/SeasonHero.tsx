'use client'
/** CX-APP-2 — the shop's own season: a few of its real items, one to a page, swiped with a thumb. */
import { useRef, useState } from 'react'
import './cx.css'
import { CX } from './tokens'

const { display: FD, body: FB, white: WHITE, lime: LIME, ink: INK } = CX
export interface SeasonSlide { product_id: string; name: string; price: number; image_url: string; headline: string; line: string; colour: string }

export function SeasonHero({ slug, season, slides, greeting, children }: { slug: string; season: string; slides: SeasonSlide[]; greeting: string; children: React.ReactNode }) {
  const [at, setAt] = useState(0)
  const strip = useRef<HTMLDivElement>(null)
  const go = (i: number) => strip.current?.scrollTo({ left: i * strip.current.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  const now = slides[Math.min(at, slides.length - 1)]!
  return (
    <section aria-roledescription="carousel" aria-label={season || 'In season'} style={{ position: 'relative', height: 'min(74dvh, 640px)', minHeight: 520, zIndex: 1, overflow: 'hidden', background: 'radial-gradient(circle at 50% 46%, rgba(255,255,255,0.26), rgba(255,255,255,0) 60%) ' + now.colour, backgroundColor: now.colour, ['--cx-ring' as never]: WHITE, transition: 'background-color 450ms' }}>
      <style>{`.cx-season::-webkit-scrollbar { display: none } .cx-season-pic { transition: transform 500ms cubic-bezier(0.22,1,0.36,1), opacity 350ms } .cx-season-pic[data-on=false] { transform: scale(0.8) rotate(-5deg); opacity: 0.35 } @media (prefers-reduced-motion: reduce) { .cx-season-pic { transition: none } }`}</style>
      {children}
      <p style={{ position: 'absolute', top: 116, left: 20, right: 20, margin: 0, fontFamily: FB, fontSize: 14, color: 'rgba(255,255,255,0.9)', zIndex: 2, display: 'flex', justifyContent: 'space-between', gap: 16 }}><span>{greeting}</span><span>{season}</span></p>
      <div ref={strip} className="cx-season" tabIndex={0} onScroll={e => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        style={{ position: 'absolute', inset: 0, display: 'flex', overflowX: 'auto', scrollSnapType: 'x mandatory', scrollbarWidth: 'none' }}>
        {slides.map((s, i) => (
          <div key={s.product_id} aria-roledescription="slide" aria-label={`${i + 1} of ${slides.length}: ${s.name}`} style={{ flex: '0 0 100%', scrollSnapAlign: 'center', scrollSnapStop: 'always', overflow: 'hidden', padding: '142px 20px 92px', display: 'flex', flexDirection: 'column' }}>
            <h2 style={{ fontFamily: FD, fontStyle: 'italic', fontWeight: 500, fontSize: 44, lineHeight: 0.98, letterSpacing: '-0.01em', color: WHITE, margin: 0, maxWidth: '9em', textWrap: 'balance' as never }}>{s.headline || s.name}</h2>
            <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
              {/* The next and the last one, so it is plain there is more to swipe to. */}
              {[slides[i - 1], slides[i + 1]].map((n, side) => n && (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={n.product_id} src={n.image_url} alt="" aria-hidden draggable={false} style={{ position: 'absolute', [side ? 'right' : 'left']: -66, top: '30%', width: 150, height: '46%', objectFit: 'contain', opacity: 0.55, filter: 'drop-shadow(0 10px 12px rgba(0,0,0,0.25))' }} />
              ))}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="cx-season-pic" data-on={i === at} src={s.image_url} alt={s.name} draggable={false} style={{ position: 'relative', maxWidth: '78%', width: 300, height: '100%', objectFit: 'contain', filter: 'drop-shadow(0 22px 26px rgba(0,0,0,0.35))' }} />
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14 }}>
              <div style={{ flex: 1, minWidth: 0, color: WHITE, fontFamily: FB }}>
                <p style={{ margin: 0, fontSize: 15, fontWeight: 600, display: 'flex', gap: 12, flexWrap: 'wrap', columnGap: 12 }}><span>{s.name}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{'$' + (Number(s.price) || 0).toFixed(2)}</span></p>
                {s.line && <p style={{ margin: '3px 0 0', fontSize: 14, lineHeight: 1.4, color: 'rgba(255,255,255,0.88)' }}>{s.line}</p>}
              </div>
              <a className="cx-focus" href={'/' + slug + '/item/' + s.product_id} style={{ flexShrink: 0, minHeight: 48, padding: '0 20px', borderRadius: 24, background: LIME, color: INK, fontFamily: FB, fontSize: 15, fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>Make it yours</a>
            </div>
          </div>
        ))}
      </div>
      {slides.length > 1 && <div style={{ position: 'absolute', left: 0, right: 0, bottom: 40, display: 'flex', justifyContent: 'center', zIndex: 2 }}>
        {slides.map((s, i) => <button key={s.product_id} className="cx-focus" onClick={() => go(i)} aria-label={'Show ' + s.name} aria-current={i === at} style={{ width: 32, height: 44, padding: 0, border: 'none', background: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}><span style={{ width: i === at ? 20 : 7, height: 7, borderRadius: 4, background: i === at ? WHITE : 'rgba(255,255,255,0.5)', transition: 'width 220ms' }} /></button>)}
      </div>}
    </section>
  )
}
