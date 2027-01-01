'use client'

import { isSoldOut } from '@/lib/products/availability'
import { useState, useRef, useEffect } from 'react'
import { CxTabBar } from '../CxTabBar'
import { ItemLetter } from '@/components/public/ItemPicture'
import { useVenue } from '@/components/public/venue'
import type { SearchProduct } from './page'

const BG = '#f3efe4'
const INK = '#0a0a0a'
const ACCENT = '#d9f54e'
const ACCENT_TEXT = '#2f3a06'
const INK_MUTED = '#5a6070'
const CARD_BG = '#fff'
const FB = "var(--font-body, 'Outfit'), system-ui, sans-serif"
const FD = "var(--font-display, 'Cormorant'), Georgia, serif"

export function SearchClient({ slug, products, note = null }: {
  /** M224 — why alcohol is not listed just now. */
  note?: string | null
  slug: string
  products: SearchProduct[]
}) {
  const { words } = useVenue()
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 250)
    return () => clearTimeout(t)
  }, [query])

  const q = debouncedQuery.trim().toLowerCase()
  const hasSearched = q.length >= 2
  const results = hasSearched
    ? products.filter(p =>
        p.name.toLowerCase().includes(q) ||
        (p.description ?? '').toLowerCase().includes(q)
      )
    : []

  return (
    <div style={{
      width: '100%', maxWidth: '28rem', margin: '0 auto',
      minHeight: '100dvh', background: BG, fontFamily: FB, color: INK,
    }}>
      <style>{`
        body { background: #f3efe4 }
        *, *::before, *::after { box-sizing: border-box }
      `}</style>

      {/* Header */}
      <div style={{ padding: '52px 20px 16px' }}>
        <h1 style={{
          fontFamily: FD, fontStyle: 'italic', fontSize: 38, fontWeight: 400,
          margin: '0 0 16px', letterSpacing: '-0.01em',
        }}>
          Search
        </h1>
        {note && <p style={{ margin: '0 0 14px', fontSize: 15, lineHeight: 1.45 }}>{note}</p>}

        <div style={{ position: 'relative' }}>
          <svg
            width="18" height="18" viewBox="0 0 18 18"
            fill="none" stroke={INK_MUTED} strokeWidth="1.5" strokeLinecap="round"
            style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
          >
            <circle cx="8" cy="8" r="5" />
            <path d="M13 13l3.5 3.5" />
          </svg>
          <input
            ref={inputRef}
            autoFocus
            type="text" inputMode="search" enterKeyHint="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={words.find}
            aria-label={words.find}
            style={{
              width: '100%',
              padding: '14px 40px 14px 42px',
              border: '1.5px solid rgba(0,0,0,0.1)', borderRadius: 14,
              fontFamily: FB, fontSize: 16, color: INK, background: CARD_BG,
              outline: 'none',
            }}
          />
          {query && (
            <button
              onClick={() => { setQuery(''); inputRef.current?.focus() }}
              style={{
                position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
                background: 'rgba(0,0,0,0.08)', border: 'none', borderRadius: '50%',
                width: 24, height: 24, cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" stroke={INK_MUTED} strokeWidth="2" strokeLinecap="round">
                <path d="M2 2l8 8M10 2L2 10" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Results */}
      <div style={{
        padding: '0 16px',
        paddingBottom: 'calc(80px + env(safe-area-inset-bottom) + 24px)',
      }}>
        {!hasSearched ? (
          <p style={{ fontFamily: FB, fontSize: 14, color: INK_MUTED, textAlign: 'center', paddingTop: 60 }}>
            {words.startTyping}
          </p>
        ) : results.length === 0 ? (
          <p style={{ fontFamily: FB, fontSize: 14, color: INK_MUTED, textAlign: 'center', paddingTop: 60 }}>
            {'No results for "' + debouncedQuery.trim() + '"'}
          </p>
        ) : (
          <>
            <p style={{ fontFamily: FB, fontSize: 13, color: INK_MUTED, marginBottom: 12 }}>
              {results.length + ' result' + (results.length !== 1 ? 's' : '')}
            </p>
            {results.map(product => (
              <a
                key={product.id}
                href={'/' + slug + '/item/' + product.id}
                style={{ textDecoration: 'none', display: 'block', marginBottom: 10 }}
              >
                <div style={{
                  background: CARD_BG, borderRadius: 16, padding: '14px 16px',
                  display: 'flex', gap: 14, alignItems: 'center', opacity: isSoldOut(product) ? 0.55 : 1,
                  boxShadow: '0 2px 10px rgba(0,0,0,0.05)',
                }}>
                  <div style={{
                    width: 68, height: 68, flexShrink: 0, borderRadius: 12, overflow: 'hidden', background: '#f0ede8',
                  }}>
                    {!product.image_url && <ItemLetter name={product.name} size={30} />}
                    {product.image_url && <img src={product.image_url} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{
                      fontFamily: FB, fontSize: 15, fontWeight: 700, color: INK,
                      margin: '0 0 3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}>
                      {product.name}
                    </p>
                    {product.description && (
                      <p style={{
                        fontFamily: FB, fontSize: 12, color: INK_MUTED, margin: 0,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }}>
                        {product.description}
                      </p>
                    )}
                  </div>

                  <div style={{ flexShrink: 0, textAlign: 'right' }}>
                    <p style={{
                      fontFamily: FD, fontStyle: 'italic', fontSize: 18,
                      color: INK, margin: '0 0 6px', fontWeight: 700,
                    }}>
                      {'$' + Number(product.price).toFixed(2)}
                    </p>
                    <span style={{
                      display: 'inline-block', background: isSoldOut(product) ? 'rgba(0,0,0,0.08)' : ACCENT, color: isSoldOut(product) ? INK : ACCENT_TEXT,
                      fontFamily: FB, fontSize: 11, fontWeight: 700,
                      padding: '3px 10px', borderRadius: 999,
                    }}>
                      {isSoldOut(product) ? 'Sold out' : 'Order'}
                    </span>
                  </div>
                </div>
              </a>
            ))}
          </>
        )}
      </div>

      <CxTabBar slug={slug} active="search" />
    </div>
  )
}