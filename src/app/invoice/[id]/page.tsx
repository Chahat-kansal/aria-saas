'use client'
import PoweredBy from '@/components/brand/PoweredBy'
import { ShopMark } from '@/components/brand/ShopLogo'
import { PayByCard } from '@/components/invoices/PayByCard'
import { SaveCopy } from '@/components/public/SaveCopy'

import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'next/navigation'

interface LineItem {
  id: string
  description: string
  quantity: number
  unit_price: number
  gst_applicable: boolean
  line_total: number
}

interface Invoice {
  id: string
  invoice_number: string
  business_id?: string | null
  status: string
  issue_date: string | null
  due_date: string | null
  bill_to_name: string
  bill_to_email: string | null
  bill_to_address: string | null
  subtotal: number
  gst_total: number
  total: number
  notes: string | null
  pdf_url: string | null
  paid_at: string | null
  signature_token: string | null
  signed_at: string | null
  signed_by_name: string | null
}

interface Business {
  name: string
  abn: string | null
  address: string | null
  phone: string | null
  logo_url: string | null
}

export default function PublicInvoicePage() {
  const { id } = useParams<{ id: string }>()
  // SECURITY-P1 (H-06) — the API now requires the view token (?t=) that's embedded in the emailed
  // link; a bare invoice UUID with no token 404s.
  const searchParams = useSearchParams()
  const viewToken = searchParams.get('t') ?? ''
  const [invoice, setInvoice] = useState<Invoice | null>(null)
  const [business, setBusiness] = useState<Business | null>(null)
  const [lines, setLines] = useState<LineItem[]>([])
  const [cardPay, setCardPay] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [paidLoading, setPaidLoading] = useState(false)
  const [paidMethod, setPaidMethod] = useState<'cash' | 'bank_transfer' | null>(null)
  const [markedPaid, setMarkedPaid] = useState(false)
  const [paidError, setPaidError] = useState('')
  const [sigAgreed, setSigAgreed] = useState(false)
  const [sigName, setSigName] = useState('')
  const [sigLoading, setSigLoading] = useState(false)
  const [sigDone, setSigDone] = useState(false)
  const [sigError, setSigError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    fetch('/api/invoices/public/' + id + '?t=' + encodeURIComponent(viewToken))
      .then(r => r.json())
      .then(d => {
        if (d.error) { setError(d.error); return }
        setInvoice(d.invoice)
        setBusiness(d.business)
        setLines(d.lines ?? [])
        setCardPay(!!d.card_pay)
      })
      .catch(() => setError('Failed to load invoice'))
      .finally(() => setLoading(false))
  }, [id, viewToken])

  async function signInvoice() {
    if (!invoice || sigLoading || !sigAgreed || sigName.trim().length < 2) return
    setSigLoading(true)
    setSigError(null)
    try {
      const res = await fetch('/api/invoices/public/' + id + '/sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signature_token: invoice.signature_token, name: sigName.trim() }),
      })
      const d = await res.json()
      if (d.ok) {
        setSigDone(true)
        setInvoice(prev => prev ? { ...prev, signed_at: d.signed_at, signed_by_name: d.signed_by_name } : prev)
      } else {
        setSigError(d.error ?? 'Signing failed')
      }
    } catch {
      setSigError('Network error — try again')
    } finally {
      setSigLoading(false)
    }
  }

  async function markPaid(method: 'cash' | 'bank_transfer') {
    if (!invoice || paidLoading) return
    setPaidLoading(true); setPaidError('')
    setPaidMethod(method)
    try {
      const res = await fetch('/api/invoices/public/' + id + '/paid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, signature_token: invoice.signature_token }),
      })
      const d = await res.json().catch(() => ({}))
      if (d.ok) setMarkedPaid(true)
      else setPaidError(d.error ?? 'That could not be saved. Please try again.')
    } catch { setPaidError('We could not reach the server. Please try again.')
    } finally {
      setPaidLoading(false)
    }
  }

  if (loading) return (
    <div style={{ minHeight: '100vh', color: '#1a1a1a', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f5faf7', fontFamily: 'Arial, sans-serif' }}>
      <p style={{ color: '#555', fontSize: '15px' }}>Loading invoice…</p>
    </div>
  )

  if (error || !invoice || !business) return (
    <div style={{ minHeight: '100vh', color: '#1a1a1a', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f5faf7', fontFamily: 'Arial, sans-serif' }}>
      <p style={{ color: '#1a1a1a', fontSize: '16px', lineHeight: 1.5, maxWidth: 340, textAlign: 'center', padding: 24 }}>{error && error !== 'Not found' ? error : 'We could not find this invoice. The link may be incomplete: please open the full link from your email, or ask the business to send it again.'}</p>
    </div>
  )

  const issueDate = invoice.issue_date ? new Date(invoice.issue_date).toLocaleDateString('en-AU') : ''
  const dueDate = invoice.due_date ? new Date(invoice.due_date).toLocaleDateString('en-AU') : ''
  // "Paid" is the owner's word. A customer saying so is "waiting for the business to confirm".
  const isPaid = invoice.status === 'paid'
  const waiting = !isPaid && (markedPaid || invoice.status === 'pending_payment_confirm')
  const isVoid = invoice.status === 'voided' || invoice.status === 'void'
  // Back from Stripe's page. Only Stripe's own message to the server marks it paid.
  const cardSent = searchParams.get('card') === 'sent' && !isPaid

  const statusColor = isPaid ? '#1d7a45' : invoice.status === 'overdue' ? '#b3261e' : '#a04f0b'
  const statusLabel = isPaid ? 'PAID' : waiting ? 'WAITING FOR CONFIRMATION' : invoice.status === 'overdue' ? 'OVERDUE' : invoice.status === 'sent' ? 'TO PAY' : invoice.status.toUpperCase() // "SENT" is the shop's word, not the customer's

  return (
    <div style={{ minHeight: '100vh', color: '#1a1a1a', background: '#f5faf7', padding: '32px 16px', fontFamily: 'Arial, sans-serif' }}>
      <div style={{ maxWidth: '720px', margin: '0 auto', background: '#fff', borderRadius: '10px', boxShadow: '0 4px 24px rgba(0,0,0,0.08)', padding: 'clamp(16px, 5vw, 40px)' }}>

        {/* Header */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '32px' }}>
          <div>
            {business.logo_url ? (
              <img src={business.logo_url} alt={business.name} style={{ maxHeight: '60px', maxWidth: '180px', objectFit: 'contain', marginBottom: '12px', display: 'block' }} />
            ) : <ShopMark name={business.name} size={52} style={{ marginBottom: 12 }} />}
            <h1 style={{ fontSize: '22px', fontWeight: 700, color: '#2D5240', margin: '0 0 4px' }}>TAX INVOICE</h1>
            <p style={{ margin: '0', fontSize: '17px', fontWeight: 600 }}>{business.name}</p>
            {business.abn && <p style={{ margin: '2px 0', fontSize: '13px', color: '#555' }}>ABN: {business.abn}</p>}
            {business.address && <p style={{ margin: '2px 0', fontSize: '13px', color: '#555' }}>{business.address}</p>}
            {business.phone && <p style={{ margin: '2px 0', fontSize: '13px', color: '#555' }}>{business.phone}</p>}
          </div>
          <div style={{ textAlign: 'right', marginLeft: 'auto' }}>
            <p style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700, color: '#2D5240' }}>{invoice.invoice_number}</p>
            <span style={{ display: 'inline-block', background: statusColor, color: '#fff', borderRadius: '4px', padding: '3px 10px', fontSize: '11px', fontWeight: 700, letterSpacing: '0.5px' }}>{statusLabel}</span>
            {issueDate && <p style={{ margin: '8px 0 2px', fontSize: '13px', color: '#555' }}>Issued: {issueDate}</p>}
            {dueDate && <p style={{ margin: '2px 0', fontSize: '13px', color: '#555' }}>Due: {dueDate}</p>}
          </div>
        </div>

        {/* Bill to */}
        <div style={{ background: '#f5faf7', borderRadius: '6px', padding: '16px', marginBottom: '24px' }}>
          <p style={{ margin: '0 0 4px', fontSize: '12px', color: '#56645c', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Bill to</p>
          <p style={{ margin: '0 0 2px', fontSize: '15px', fontWeight: 600 }}>{invoice.bill_to_name}</p>
          {invoice.bill_to_email && <p style={{ margin: '2px 0', fontSize: '13px', color: '#555' }}>{invoice.bill_to_email}</p>}
          {invoice.bill_to_address && <p style={{ margin: '2px 0', fontSize: '13px', color: '#555' }}>{invoice.bill_to_address}</p>}
        </div>

        {/* Line items */}
        <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '24px' }}>
          <thead>
            <tr style={{ background: '#2D5240', color: '#fff' }}>
              <th style={{ padding: '10px 6px', textAlign: 'left', fontSize: '13px' }}>Description</th>
              <th style={{ padding: '10px 6px', textAlign: 'center', fontSize: '13px' }}>Qty</th>
              <th style={{ padding: '10px 6px', textAlign: 'right', fontSize: '13px' }}>Unit Price</th>
              <th style={{ padding: '10px 6px', textAlign: 'center', fontSize: '13px' }}>GST</th>
              <th style={{ padding: '10px 6px', textAlign: 'right', fontSize: '13px' }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {lines.map(l => (
              <tr key={l.id}>
                <td style={{ padding: '10px 6px', borderBottom: '1px solid #e8f0eb', fontSize: '13px' }}>{l.description}</td>
                <td style={{ padding: '10px 6px', borderBottom: '1px solid #e8f0eb', fontSize: '13px', textAlign: 'center' }}>{l.quantity}</td>
                <td style={{ padding: '10px 6px', borderBottom: '1px solid #e8f0eb', fontSize: '13px', textAlign: 'right', whiteSpace: 'nowrap' }}>${(l.unit_price || 0).toFixed(2)}</td>
                <td style={{ padding: '10px 6px', borderBottom: '1px solid #e8f0eb', fontSize: '13px', textAlign: 'center' }}>{l.gst_applicable ? 'Yes' : 'No'}</td>
                <td style={{ padding: '10px 6px', borderBottom: '1px solid #e8f0eb', fontSize: '13px', textAlign: 'right', whiteSpace: 'nowrap' }}>${(l.line_total || 0).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals */}
        <div style={{ marginLeft: 'auto', width: '260px', marginBottom: '32px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', fontSize: '13px', color: '#555' }}>
            <span>Subtotal (ex-GST)</span><span>${(invoice.subtotal || 0).toFixed(2)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', fontSize: '13px', color: '#555' }}>
            <span>GST (10%)</span><span>${(invoice.gst_total || 0).toFixed(2)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', fontSize: '17px', fontWeight: 700, borderTop: '2px solid #2D5240', marginTop: '6px' }}>
            <span>Total (AUD)</span><span>${(invoice.total || 0).toFixed(2)}</span>
          </div>
        </div>

        {invoice.notes && (
          <p style={{ marginBottom: '24px', fontSize: '13px', color: '#555' }}><strong>Notes:</strong> {invoice.notes}</p>
        )}

        {/* PDF download */}
        {invoice.pdf_url && (
          <div style={{ marginBottom: '24px' }}>
            <a href={invoice.pdf_url} target="_blank" rel="noreferrer" style={{ display: 'inline-block', padding: '10px 20px', background: '#2D5240', color: '#fff', borderRadius: '6px', fontSize: '13px', fontWeight: 600, textDecoration: 'none' }}>
              Download PDF
            </a>
          </div>
        )}

        {/* MS-MONEY (M100) — pay by card */}
        {cardSent && <p role="status" style={{ borderTop: '1px solid #e8f0eb', paddingTop: '24px', marginBottom: '24px', fontSize: '15px', lineHeight: 1.6 }}>Thank you. Your bank is confirming the payment. This invoice will show as paid in a minute or two.</p>}
        {!isPaid && !waiting && !isVoid && !cardSent && invoice.status !== 'draft' && (
          <div style={{ borderTop: '1px solid #e8f0eb', paddingTop: '24px', marginBottom: '24px' }}>
            {cardPay && invoice.signature_token ? <PayByCard url={'/api/invoices/public/' + id + '/pay'} body={{ signature_token: invoice.signature_token }} amount={'$' + (Number(invoice.total) || 0).toFixed(2)} />
              : <p style={{ fontSize: '14px', color: '#56645c', margin: 0, lineHeight: 1.5 }}>{business.name} does not take card payments online. Please pay by bank transfer or cash.</p>}
          </div>
        )}

        {/* Mark as paid */}
        {isVoid && <p style={{ borderTop: '1px solid #e8f0eb', paddingTop: '24px', fontSize: '14px', color: '#c0392b' }}>This invoice was cancelled. Please do not pay it.</p>}
        {!isPaid && !waiting && !isVoid && !cardSent && (
          <div style={{ borderTop: '1px solid #e8f0eb', paddingTop: '24px' }}>
            {paidError && <p role="alert" style={{ fontSize: '13px', color: '#c0392b', margin: '0 0 12px' }}>{paidError}</p>}
            <p style={{ fontSize: '14px', fontWeight: 600, marginBottom: '12px', color: '#1a1a1a' }}>Mark as paid</p>
            <p style={{ fontSize: '12px', color: '#56645c', marginBottom: '16px' }}>The business owner will confirm receipt separately.</p>
            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                onClick={() => markPaid('cash')}
                disabled={paidLoading}
                style={{ padding: '10px 20px', background: paidLoading && paidMethod === 'cash' ? '#a0b8ac' : '#2D5240', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: paidLoading ? 'not-allowed' : 'pointer' }}
              >
                {paidLoading && paidMethod === 'cash' ? 'Marking…' : 'Paid by Cash'}
              </button>
              <button
                onClick={() => markPaid('bank_transfer')}
                disabled={paidLoading}
                style={{ padding: '10px 20px', background: paidLoading && paidMethod === 'bank_transfer' ? '#a0b8ac' : '#2D5240', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '13px', fontWeight: 600, cursor: paidLoading ? 'not-allowed' : 'pointer' }}
              >
                {paidLoading && paidMethod === 'bank_transfer' ? 'Marking…' : 'Bank Transfer'}
              </button>
            </div>
          </div>
        )}

        {(isPaid || waiting) && (
          <div style={{ borderTop: '1px solid #e8f0eb', paddingTop: '24px', textAlign: 'center' }}>
            <p style={{ color: '#1d7a45', fontSize: '15px', fontWeight: 600 }}>{isPaid ? 'Payment received — thank you!' : 'Thank you. The business has been told.'}</p>
            <p style={{ color: '#56645c', fontSize: '12px', marginTop: '4px' }}>{isPaid ? 'This invoice is paid in full.' : 'It will show as paid once ' + business.name + ' confirms the money has arrived.'}</p>
          </div>
        )}

        {/* E-signature block */}
        {invoice.signature_token && !isPaid && !isVoid && (
          <div style={{ borderTop: '1px solid #e8f0eb', paddingTop: '24px', marginTop: '8px' }}>
            {(invoice.signed_at || sigDone) ? (
              <div style={{ background: '#f0faf4', borderRadius: '8px', padding: '16px', textAlign: 'center' }}>
                <p style={{ color: '#1d7a45', fontSize: '14px', fontWeight: 600, margin: '0 0 4px' }}>Invoice signed</p>
                <p style={{ color: '#555', fontSize: '12px', margin: 0 }}>
                  Signed by <strong>{invoice.signed_by_name ?? sigName}</strong>
                  {invoice.signed_at ? ' on ' + new Date(invoice.signed_at).toLocaleString('en-AU') : ''}
                </p>
              </div>
            ) : (
              <>
                <p style={{ fontSize: '14px', fontWeight: 600, marginBottom: '4px', color: '#1a1a1a' }}>Sign this invoice</p>
                <p style={{ fontSize: '12px', color: '#56645c', marginBottom: '16px' }}>
                  By signing, you acknowledge receipt and agree to the terms. This constitutes a valid electronic signature under Australian law.
                </p>
                <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', marginBottom: '16px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={sigAgreed}
                    onChange={e => setSigAgreed(e.target.checked)}
                    style={{ marginTop: '2px', accentColor: '#2D5240', width: '16px', height: '16px', flexShrink: 0 }}
                  />
                  <span style={{ fontSize: '13px', color: '#333' }}>
                    I have reviewed this invoice and agree to its terms
                  </span>
                </label>
                <input
                  type="text"
                  placeholder="Full legal name"
                  value={sigName}
                  onChange={e => setSigName(e.target.value)}
                  style={{ width: '100%', padding: '10px 6px', border: '1px solid #cde0d4', borderRadius: '6px', fontSize: '14px', marginBottom: '12px', boxSizing: 'border-box' }}
                />
                {sigError && <p style={{ color: '#c0392b', fontSize: '12px', marginBottom: '10px' }}>{sigError}</p>}
                <button
                  onClick={signInvoice}
                  disabled={sigLoading || !sigAgreed || sigName.trim().length < 2}
                  style={{
                    padding: '10px 24px',
                    background: sigLoading || !sigAgreed || sigName.trim().length < 2 ? '#a0b8ac' : '#2D5240',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '6px',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: sigLoading || !sigAgreed || sigName.trim().length < 2 ? 'not-allowed' : 'pointer',
                  }}
                >
                  {sigLoading ? 'Signing…' : 'Sign Invoice'}
                </button>
              </>
            )}
          </div>
        )}

        <SaveCopy />
        <p style={{ marginTop: '32px', fontSize: '11px', color: '#56645c', textAlign: 'center' }}>
          {business.abn ? <>Tax invoice for GST purposes. ABN: {business.abn} </> : null}<PoweredBy of={invoice.business_id} before={business.abn ? '— ' : ''} words="Powered by Aria OS" />
        </p>
      </div>
    </div>
  )
}
