'use client'
import { useEffect, useRef, useState } from 'react'
import JsBarcode from 'jsbarcode'
import { CX } from '@/components/cx/tokens'
import '@/components/cx/cx.css'
import { GiftFace } from '@/components/cx/GiftFace'

const { cream: BG, ink: INK, muted: MUTED, white: WHITE, display: FD, body: FB } = CX
const WHY: Record<string, string> = { off: 'This card has been switched off. Ask the shop about it.', expired: 'This card has passed its last day. Ask the shop about it.', spent: 'This card has been spent. We hope it was good.' }

export function GiftOpen({ id, slug, shop, code, balance, amount, to, message, expires, state }: { id: string; slug: string; shop: string; code: string | null; balance: number; amount: number; to: string; message: string; expires: string | null; state: 'ok' | 'off' | 'expired' | 'spent' }) {
  const [open, setOpen] = useState(false)
  const bars = useRef<SVGSVGElement>(null)
  useEffect(() => { try { if (localStorage.getItem('gift_open_' + id)) setOpen(true) } catch { /* private window: it is wrapped again */ } }, [id])
  useEffect(() => { if (open && code && bars.current) try { JsBarcode(bars.current, code, { format: 'CODE128', width: 2, height: 64, displayValue: false, margin: 0 }) } catch { /* the number below still works */ } }, [open, code])
  const unwrap = () => { setOpen(true); try { localStorage.setItem('gift_open_' + id, '1') } catch { /* fine */ } }
  return (
    <main style={{ minHeight: '100dvh', background: BG, color: INK, fontFamily: FB, maxWidth: '28rem', margin: '0 auto', overflowX: 'clip', padding: '56px 18px 48px', display: 'flex', flexDirection: 'column' }}>
      <style>{`*, *::before, *::after { box-sizing: border-box }
        .gw-half { position: absolute; top: 0; bottom: 0; width: 50.5%; background: #2d5240; transition: transform 620ms cubic-bezier(0.6,0,0.2,1), opacity 300ms 360ms } .gw-bow { transition: transform 420ms cubic-bezier(0.5,-0.4,0.8,1), opacity 260ms 160ms }
        .gw[data-open=true] .gw-l { transform: translateX(-104%) rotate(-7deg); opacity: 0 } .gw[data-open=true] .gw-r { transform: translateX(104%) rotate(7deg); opacity: 0 } .gw[data-open=true] .gw-bow { transform: translateY(-150px) rotate(24deg) scale(1.15); opacity: 0 }
        .gw-in { opacity: 0; transform: translateY(14px) } .gw-in[data-open=true] { opacity: 1; transform: none; transition: opacity 400ms 420ms, transform 480ms 420ms cubic-bezier(0.22,1,0.36,1) }
        @media (prefers-reduced-motion: reduce) { .gw-half, .gw-bow, .gw-in[data-open=true] { transition: opacity 150ms } }`}</style>
      <h1 style={{ fontFamily: FD, fontStyle: 'italic', fontWeight: 500, fontSize: 42, lineHeight: 1, margin: '0 0 20px', overflowWrap: 'anywhere' }}>{open ? 'Enjoy it' + (to ? ', ' + to : '') : to ? to + ', this is for you' : 'This is for you'}</h1>
      <div className="gw" data-open={open} style={{ position: 'relative', borderRadius: 24, overflow: open ? 'visible' : 'hidden' }}>
        <div aria-hidden={!open}><GiftFace shop={shop} amount={amount} to={to} message={message} /></div>
        <button className="cx-f" onClick={unwrap} aria-label="Unwrap your gift" disabled={open} style={{ position: 'absolute', inset: 0, border: 'none', background: 'none', padding: 0, borderRadius: 24, overflow: open ? 'visible' : 'hidden', cursor: open ? 'default' : 'pointer', pointerEvents: open ? 'none' : 'auto' }}>
          <span className="gw-half gw-l" style={{ left: 0 }} /><span className="gw-half gw-r" style={{ right: 0 }} />
          <svg className="gw-bow" aria-hidden viewBox="0 0 340 210" preserveAspectRatio="xMidYMid slice" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}><path d="M170 0 V210 M0 112 H340" stroke="#d9f54e" strokeWidth="22" /><path d="M170 110 C120 38 62 60 88 98 C106 122 150 118 170 110 C190 118 234 122 252 98 C278 60 220 38 170 110 Z" fill="#d9f54e" stroke="#b7d338" strokeWidth="2" /><circle cx="170" cy="108" r="14" fill="#c3df3f" /></svg>
        </button>
      </div>
      {!open ? <button className="cx-f" onClick={unwrap} style={{ marginTop: 22, minHeight: 54, borderRadius: 27, border: 'none', background: INK, color: WHITE, fontFamily: FB, fontSize: 16, fontWeight: 600, cursor: 'pointer' }}>Unwrap it</button> : (
        <div className="gw-in" data-open={open} style={{ marginTop: 22 }}>
          {code ? <div style={{ background: WHITE, borderRadius: 22, padding: 20, textAlign: 'center' }}>
            <p style={{ margin: '0 0 12px', fontSize: 15 }}>{'Show this at ' + shop + '. '}<b>{'$' + balance.toFixed(2)}</b>{balance < amount ? ' left on it.' : ' to spend.'}</p>
            <svg ref={bars} role="img" aria-label="Barcode for the till" style={{ width: '100%', height: 64 }} preserveAspectRatio="none" />
            <p style={{ margin: '12px 0 0', fontSize: 19, letterSpacing: '0.06em', fontWeight: 600 }}>{code}</p>
          </div> : <p role="status" style={{ background: WHITE, borderRadius: 22, padding: 20, margin: 0, fontSize: 15, lineHeight: 1.5 }}>{WHY[state]}</p>}
          <p style={{ fontSize: 14, lineHeight: 1.5, color: MUTED, margin: '14px 4px' }}>{(expires ? 'Use it by ' + new Date(expires + 'T12:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' }) + '. ' : 'It does not run out. ') + 'No fees, and it can be spent a little at a time. Keep this link to yourself: whoever has it can use the card.'}</p>
          <a href={'/' + slug} style={{ display: 'block', textAlign: 'center', padding: 14, color: INK, fontSize: 15 }}>{'See what ' + shop + ' has'}</a>
        </div>
      )}
    </main>
  )
}
