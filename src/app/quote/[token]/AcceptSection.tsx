'use client'
import { useState, useEffect } from 'react'

const G = '#2D5240', Glight = '#7FB897'

interface Props {
  quoteId: string
  quoteToken: string
  status: string
  isExpired: boolean
  acceptedAt: string | null
  acceptedByName: string | null
  businessName: string
  total: number
  /** The venue's zone: without it the server and the phone printed different days, and React redrew the page. */
  timeZone: string
}

export default function AcceptSection({ quoteId, quoteToken, status, isExpired, acceptedAt, acceptedByName, businessName, total, timeZone }: Props) {
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [accepted, setAccepted] = useState(status === 'accepted')
  const [acceptedBy, setAcceptedBy] = useState(acceptedByName)
  const [acceptedTime, setAcceptedTime] = useState(acceptedAt)

  useEffect(() => {
    fetch(`/api/quotes/${quoteId}/view`, { method: 'POST' }).catch(() => {})
  }, [quoteId])

  if (accepted) {
    return (
      <div style={{ background: 'rgba(29,158,117,0.08)', border: '1px solid rgba(29,158,117,0.3)', borderRadius: 12, padding: '24px', textAlign: 'center' }}>
        <div style={{ fontSize: 32, marginBottom: 10 }}>✅</div>
        <p style={{ fontSize: 17, fontWeight: 700, color: G, margin: '0 0 6px' }}>Quote Accepted</p>
        <p style={{ fontSize: 14, color: '#55665c', margin: 0 }}>
          Accepted by <strong>{acceptedBy}</strong>
          {acceptedTime ? ` on ${new Date(acceptedTime).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone })}` : ''}
        </p>
      </div>
    )
  }

  // The table's word is 'rejected'; this looked for 'declined', so a refused quote could still be accepted.
  const declined = status === 'declined' || status === 'rejected'
  if (isExpired || declined) {
    return (
      <div style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.25)', borderRadius: 12, padding: '20px', textAlign: 'center' }}>
        <p style={{ fontSize: 14, fontWeight: 600, color: '#92400e', margin: '0 0 4px' }}>
          This quote has {declined ? 'been declined' : 'expired'}.
        </p>
        <p style={{ fontSize: 13, color: '#55665c', margin: 0 }}>Please contact {businessName} for an updated quote.</p>
      </div>
    )
  }

  async function accept() {
    if (!name.trim()) { setError('Please enter your full name to accept this quote.'); return }
    setLoading(true); setError('')
    const res = await fetch(`/api/quotes/${quoteId}/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim(), token: quoteToken }),
    }).catch(() => null)
    const d = await res?.json().catch(() => null) ?? { error: 'We could not reach the server. Please refresh this page to check before trying again.' }
    if (d.ok) {
      setAccepted(true)
      setAcceptedBy(name.trim())
      setAcceptedTime(new Date().toISOString())
    } else {
      setError(d.error || 'Could not accept quote. Please try again.')
    }
    setLoading(false)
  }

  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: '28px', textAlign: 'center', border: `2px solid ${G}` }}>
      <p style={{ fontSize: 17, fontWeight: 700, color: G, margin: '0 0 4px' }}>Ready to Accept?</p>
      <p style={{ fontSize: 14, color: '#55665c', margin: '0 0 24px' }}>
        Total: <strong style={{ color: G, fontSize: 18 }}>A${total.toFixed(2)}</strong> inc. GST
      </p>
      <label htmlFor="quote-name" style={{ fontSize: 13, color: '#55665c', display: 'block', textAlign: 'left', marginBottom: 6 }}>
        Your full name (digital acceptance record)
      </label>
      <input
        id="quote-name"
        autoComplete="name"
        value={name}
        onChange={e => setName(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && accept()}
        placeholder="e.g. Jane Smith"
        style={{ width: '100%', padding: '12px 14px', border: '1px solid #d4e8db', borderRadius: 8, fontSize: 16, minHeight: 48, background: '#fff', color: '#1a2e22', boxSizing: 'border-box', marginBottom: 10, fontFamily: 'inherit' }}
      />
      {error && <p style={{ color: '#b91c1c', fontSize: 14, marginBottom: 10, textAlign: 'left' }}>{error}</p>}
      <button
        onClick={accept}
        disabled={loading}
        style={{ width: '100%', padding: '14px', background: loading ? 'rgba(45,82,64,0.5)' : G, color: '#fff', border: 'none', borderRadius: 10, fontSize: 15, fontWeight: 700, cursor: loading ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}
      >
        {loading ? 'Processing…' : `✅ Accept Quote — A$${total.toFixed(2)}`}
      </button>
      <p style={{ fontSize: 12, color: '#55665c', marginTop: 12, lineHeight: 1.5 }}>
        By clicking Accept, you confirm your agreement to the above quote and terms. This constitutes a digital acceptance record, which is legally sufficient for most Australian small business transactions.
      </p>
    </div>
  )
}
