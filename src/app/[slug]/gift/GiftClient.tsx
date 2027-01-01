'use client'
import { useState } from 'react'
import { ArrowLeft, Copy, Share2 } from 'lucide-react'
import { StripePaymentModal } from '@/components/order/StripePaymentModal'
import { saveFetch } from '@/lib/api/save-fetch'
import { CX } from '@/components/cx/tokens'
import '@/components/cx/cx.css'
import { GiftFace } from '@/components/cx/GiftFace'
import { CxTabBar } from '../CxTabBar'

const { cream: BG, ink: INK, lime: ACCENT, muted: MUTED, white: WHITE, danger: DANGER, display: FD, body: FB } = CX
const field = { width: '100%', minHeight: 50, borderRadius: 14, border: '1.5px solid rgba(10,10,10,0.16)', background: WHITE, padding: '12px 14px', fontFamily: FB, fontSize: 16, color: INK } as const
const big = { width: '100%', minHeight: 54, borderRadius: 27, border: 'none', background: INK, color: WHITE, fontFamily: FB, fontSize: 16, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 9, textDecoration: 'none' } as const

export function GiftClient({ slug, shop, on, cards, amounts, signedIn }: { slug: string; shop: string; on: boolean; cards: boolean; amounts: number[]; signedIn: boolean }) {
  const [amount, setAmount] = useState(amounts[Math.min(1, amounts.length - 1)] ?? 0)
  const [to, setTo] = useState(''), [from, setFrom] = useState(''), [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null)
  const [pay, setPay] = useState<{ client_secret: string; publishable_key: string; stripe_account?: string; payment_intent: string } | null>(null)
  const [paid, setPaid] = useState<string | null>(null), [link, setLink] = useState<string | null>(null), [copied, setCopied] = useState(false)

  const start = async () => {
    setBusy(true); setError(null)
    const res = await saveFetch('/api/public/cx/' + slug + '/gifts', { method: 'POST', inline: true, alone: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ amount, recipient: to, from, message }) })
    const d = await res.json().catch(() => null)
    setBusy(false)
    if (!res.ok || !d?.client_secret) { setError(d?.error ?? 'The payment could not start. Nothing was charged. Please try again.'); return }
    setPay(d)
  }
  const finish = async (pi: string) => {
    setPay(null); setPaid(pi); setBusy(true); setError(null)
    // The bank can take a few seconds to say yes.
    for (let i = 0; i < 5; i++) {
      const res = await saveFetch('/api/public/cx/' + slug + '/gifts/confirm', { method: 'POST', inline: true, alone: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ payment_intent: pi }) })
      const d = await res.json().catch(() => null)
      if (res.ok && d?.gift_id) { setLink(location.origin + '/' + slug + '/gift/' + d.gift_id); setBusy(false); return }
      if (d && !d.retry) { setError(d?.error ?? 'We could not make the card just now.'); break }
      await new Promise(r => setTimeout(r, 1500 + i * 1000))
      if (i === 4) setError('Your payment is still being checked by the bank. Tap below in a minute; you will not be charged again.')
    }
    setBusy(false)
  }
  const share = async () => {
    if (!link) return
    const text = (to ? to + ', ' : '') + 'here is a little something from ' + shop
    try { if (navigator.share) { await navigator.share({ title: 'A gift from ' + shop, text, url: link }); return } } catch (e) { if ((e as Error).name === 'AbortError') return }
    await navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => setError('Press and hold the link to copy it.'))
  }

  return (
    <main style={{ minHeight: '100dvh', background: BG, color: INK, fontFamily: FB, maxWidth: '28rem', margin: '0 auto', padding: '48px 18px 130px' }}>
      <style>{'*, *::before, *::after { box-sizing: border-box }'}</style>
      <a href={'/' + slug} aria-label="Back" className="cx-f" style={{ width: 44, height: 44, borderRadius: 22, background: WHITE, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: INK }}><ArrowLeft size={19} /></a>
      <h1 style={{ fontFamily: FD, fontStyle: 'italic', fontWeight: 500, fontSize: 40, lineHeight: 1, margin: '16px 0 18px' }}>{link ? 'It’s ready to give' : 'Send a gift card'}</h1>
      {!on ? <p style={{ fontSize: 16, lineHeight: 1.5 }}>{shop} is not selling gift cards here just now. Ask at the counter next time you visit.</p> : !cards && !paid ? <p style={{ fontSize: 16, lineHeight: 1.5 }}>Card payment is not set up for {shop} yet, so gift cards cannot be bought here. Ask at the counter next time you visit.</p> : <>
        <GiftFace shop={shop} amount={amount} to={to} from={from} message={message} />
        {link ? (
          <div style={{ marginTop: 20, display: 'grid', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>Send this link to {to || 'them'} however you like. Whoever has the link can spend the card, so send it only to them.</p>
            <button className="cx-f" style={big} onClick={() => void share()}><Share2 size={18} aria-hidden /> Share it</button>
            <button className="cx-f" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => {})} style={{ ...big, background: WHITE, color: INK }}><Copy size={17} aria-hidden /> {copied ? 'Copied' : 'Copy the link'}</button>
            <a href={link} style={{ color: INK, fontSize: 14, textAlign: 'center', padding: 12 }}>See what they will see</a>
          </div>
        ) : paid ? (
          <div style={{ marginTop: 20 }} role="status">
            <p style={{ fontSize: 15 }}>{busy ? 'Paid. Wrapping your card…' : error}</p>
            {!busy && <button className="cx-f" style={big} onClick={() => void finish(paid)}>Check again</button>}
          </div>
        ) : !signedIn ? (
          <div style={{ marginTop: 20 }}><p style={{ fontSize: 15, lineHeight: 1.5 }}>Sign in first, so the card is safely yours to find again.</p><a className="cx-f" style={big} href={'/' + slug + '/onboarding?next=' + encodeURIComponent('/' + slug + '/gift')}>Sign in</a></div>
        ) : (
          <form onSubmit={e => { e.preventDefault(); void start() }} style={{ marginTop: 20, display: 'grid', gap: 14 }}>
            <fieldset style={{ border: 'none', padding: 0, margin: 0 }}><legend style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>How much</legend>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{amounts.map(a => <button className="cx-f" type="button" key={a} aria-pressed={a === amount} onClick={() => setAmount(a)} style={{ flex: '1 0 72px', minHeight: 50, borderRadius: 14, border: '1.5px solid ' + (a === amount ? INK : 'rgba(10,10,10,0.16)'), background: a === amount ? ACCENT : WHITE, fontFamily: FB, fontSize: 17, fontWeight: 600, color: INK, cursor: 'pointer' }}>${a}</button>)}</div>
            </fieldset>
            <label style={{ fontSize: 14, fontWeight: 600, display: 'grid', gap: 6 }}>Who it is for<input className="cx-f" style={field} value={to} maxLength={60} onChange={e => setTo(e.target.value)} autoComplete="off" /></label>
            <label style={{ fontSize: 14, fontWeight: 600, display: 'grid', gap: 6 }}>Your message<textarea className="cx-f" style={{ ...field, minHeight: 84, resize: 'vertical' }} value={message} maxLength={240} onChange={e => setMessage(e.target.value)} /></label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: -6 }}>{['Happy birthday', 'Thank you', 'Coffee’s on me', 'Congratulations'].map(m => <button className="cx-f" type="button" key={m} aria-pressed={message === m} onClick={() => setMessage(m)} style={{ minHeight: 44, padding: '0 14px', borderRadius: 22, border: '1.5px solid ' + (message === m ? INK : 'rgba(10,10,10,0.16)'), background: message === m ? ACCENT : WHITE, fontFamily: FB, fontSize: 14, color: INK, cursor: 'pointer' }}>{m}</button>)}</div>
            <label style={{ fontSize: 14, fontWeight: 600, display: 'grid', gap: 6 }}>From<input className="cx-f" style={field} value={from} maxLength={60} onChange={e => setFrom(e.target.value)} autoComplete="given-name" /></label>
            {error && <p role="alert" style={{ color: DANGER, fontSize: 14, margin: 0 }}>{error}</p>}
            <button className="cx-f" type="submit" disabled={busy} style={{ ...big, opacity: busy ? 0.6 : 1 }}>{busy ? 'One moment…' : 'Pay $' + amount.toFixed(2)}</button>
            <p style={{ margin: 0, fontSize: 13, color: MUTED, lineHeight: 1.5 }}>Lasts at least three years, no fees. It can be spent a little at a time at {shop}. You send the link yourself after paying.</p>
          </form>
        )}
      </>}
      {pay && <StripePaymentModal clientSecret={pay.client_secret} publishableKey={pay.publishable_key} account={pay.stripe_account} orderNumber="Gift card" total={amount} onSuccess={() => void finish(pay.payment_intent)} onClose={() => setPay(null)} />}
      <CxTabBar slug={slug} active="wallet" />
    </main>
  )
}
