/** CX-APP-2 — the front of a gift card: the shop's name, the amount, and the sender's own words. */
const FD = "var(--font-display, 'Cormorant'), Georgia, serif"
const FB = "var(--font-body, 'Outfit'), system-ui, sans-serif"
export function GiftFace({ shop, amount, to, from, message }: { shop: string; amount: number; to?: string; from?: string; message?: string }) {
  return (
    <div style={{ position: 'relative', borderRadius: 24, overflow: 'hidden', minHeight: 210, background: '#2d5240', color: '#fff', padding: 20, display: 'flex', flexDirection: 'column', boxShadow: '0 16px 36px rgba(20,40,30,0.28)' }}>
      <svg aria-hidden viewBox="0 0 340 210" preserveAspectRatio="xMaxYMid slice" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}><path d="M250 0 V210" stroke="#d9f54e" strokeWidth="22" /><path d="M250 74 C214 22 170 40 190 66 C204 84 236 80 250 74 C264 80 296 84 310 66 C330 40 286 22 250 74 Z" fill="#d9f54e" /><path d="M250 76 L222 128 L244 118 L250 92 L256 118 L278 128 Z" fill="#c3df3f" /></svg>
      <p style={{ position: 'relative', margin: 0, fontFamily: FB, fontSize: 14, maxWidth: '62%' }}>{shop}</p>
      <p style={{ position: 'relative', margin: '2px 0 auto', fontFamily: FD, fontStyle: 'italic', fontWeight: 500, fontSize: 56, lineHeight: 1 }}>{'$' + (Number.isInteger(amount) ? amount : amount.toFixed(2))}</p>
      <div style={{ position: 'relative', maxWidth: '64%', fontFamily: FB, fontSize: 14, lineHeight: 1.4, overflowWrap: 'anywhere' }}>
        {to && <p style={{ margin: 0, fontWeight: 600 }}>{'For ' + to}</p>}
        {message && <p style={{ margin: '2px 0 0', whiteSpace: 'pre-line' }}>{message}</p>}
        {from && <p style={{ margin: '2px 0 0' }}>{'From ' + from}</p>}
      </div>
    </div>
  )
}
