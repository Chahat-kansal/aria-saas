'use client'
/** MS-MONEY (M93d) — connect the shop's own Stripe account, see how it stands, disconnect. The owner only: for anyone else there is nothing here. */
import { useEffect, useState } from 'react'
import { useBusiness } from '@/components/providers/BusinessProvider'
import { useRead } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'

interface Connection { state: 'off' | 'none' | 'more' | 'connected'; says: string; needs: number }
// The page's own classes, so the card follows the till's light and dark looks.
const CARD = 'bg-white rounded-2xl border border-[rgba(0,0,0,.08)] p-5 mb-4 text-[#1a1a16]', SOFT = 'text-[rgba(26,26,22,.7)]', TITLE = 'text-sm font-semibold text-[#1a1a16]'
const main = { minHeight: 44, padding: '0 18px', borderRadius: 12, border: 'none', background: '#2D5240', color: '#fff', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' } as const
const plain = { minHeight: 44, background: 'none', border: 'none', padding: 0, color: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3 } as const
const WORD = { off: 'Not switched on', none: 'Not connected', more: 'Needs more details', connected: 'Connected' } as const

export function ShopStripe() {
  const bid = useBusiness()?.id, at = '?business_id=' + encodeURIComponent(bid ?? ''), url = '/api/payments/connect'
  const read = useRead<Connection>(bid ? url + at : null, { what: 'your Stripe account', quiet: true }), d = read.data
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [sure, setSure] = useState(false), [said, setSaid] = useState('')
  useEffect(() => {
    const back = new URLSearchParams(window.location.search).get('stripe'); if (!back) return
    if (back === 'again') setSaid('That Stripe page had run out. Press the button to carry on where you left off.')
    window.history.replaceState(null, '', window.location.pathname)
  }, [])
  async function send(action: 'start' | 'disconnect') {
    setBusy(true); setError(''); setSaid('')
    const r = await saveFetch(url, { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: bid, action }) }), a = await r.json().catch(() => ({})) as { url?: string; error?: string; revoked?: boolean }
    if (r.ok && a.url) { window.location.assign(a.url); return }
    if (!r.ok) setError(a.error ?? 'That did not go through. Please try again.')
    else { setSure(false); setSaid(a.revoked ? 'Disconnected. Your Stripe account is still yours.' : 'Disconnected. Customers can no longer pay by card here. Your Stripe account is still yours; to remove Aria from it as well, open your Stripe settings and look for connected platforms.'); await read.reload() }
    setBusy(false)
  }
  // A manager is refused by the server: the card is the owner's, so nothing is shown.
  if (!bid || (!d && /owner/i.test(read.error ?? ''))) return null
  if (read.loading) return <section className={CARD} aria-busy="true"><h3 className={TITLE}>Card payments online</h3><p className={SOFT} style={{ fontSize: 14, margin: '8px 0 0' }}>Checking your Stripe account…</p></section>
  return (
    <section className={CARD} aria-label="Your Stripe account">
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '4px 12px' }}>
        <h3 className={TITLE}>Card payments online</h3>{d && <span className={SOFT} style={{ fontSize: 13, fontWeight: 600 }}>{WORD[d.state]}</span>}
      </div>
      <p className={SOFT} style={{ fontSize: 14, lineHeight: 1.5, margin: '8px 0 0' }}>{d ? d.says : 'Aria could not check your Stripe account just now.'}{d && d.state === 'connected' && d.needs > 0 ? ' Stripe will soon need a few more details to keep it that way.' : ''}</p>
      {d?.state === 'none' && <p className={SOFT} style={{ fontSize: 14, lineHeight: 1.5, margin: '8px 0 0' }}>Connect your own Stripe account to take cards for online orders, gift cards, balance top-ups and invoices. The money goes to you, never through Aria. Stripe charges you its own card fees. Until then, online orders are paid at your shop.</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 20px', marginTop: d?.state === 'off' ? 0 : 12 }}>
        {!d && <button type="button" style={plain} onClick={() => void read.reload()}>Check again</button>}
        {d && (d.state === 'none' || d.state === 'more' || (d.state === 'connected' && d.needs > 0)) && <button type="button" disabled={busy} style={{ ...main, opacity: busy ? 0.6 : 1 }} onClick={() => void send('start')}>{busy ? 'One moment…' : d.state === 'none' ? 'Connect your Stripe' : 'Finish with Stripe'}</button>}
        {d && (d.state === 'connected' || d.state === 'more') && !sure && <button type="button" disabled={busy} style={plain} onClick={() => setSure(true)}>Disconnect</button>}
      </div>
      {sure && <div style={{ marginTop: 8 }}><p style={{ fontSize: 14, margin: 0, lineHeight: 1.5 }}>Customers will not be able to pay you by card online until you connect again.</p>
        <div style={{ display: 'flex', gap: 20 }}><button type="button" disabled={busy} style={{ ...plain, color: '#ef4444' }} onClick={() => void send('disconnect')}>{busy ? 'One moment…' : 'Yes, disconnect'}</button><button type="button" disabled={busy} style={plain} onClick={() => setSure(false)}>Keep it</button></div></div>}
      {said && <p role="status" style={{ fontSize: 14, margin: '8px 0 0', lineHeight: 1.5 }}>{said}</p>}
      {error && <p role="alert" style={{ fontSize: 14, margin: '8px 0 0', color: '#ef4444', lineHeight: 1.5 }}>{error}</p>}
    </section>
  )
}
