'use client'
import { ShopLogo } from '@/components/brand/ShopLogo'
import { SaveCopy } from '@/components/public/SaveCopy'
import { useState, useEffect } from 'react'
import { useParams, useSearchParams } from 'next/navigation'

interface SaleData {
  sale: {
    id: string; sale_number: string; total_amount: number; tip?: number; tax_amount: number
    discount_amount: number; payment_method: string; created_at: string; status?: string
    customer: { name: string; email: string | null } | null
  }
  items: Array<{ product_name: string; quantity: number; unit_price: number; discount_percent: number; line_total: number; modifiers?: Array<{ name?: string }> | null }>
  payments: Array<{ payment_method: string; amount: number; reference: string | null }>
  business: { name: string; abn: string | null; phone: string | null; email: string | null; address: string | null; timezone?: string | null; logo_url?: string | null } | null
  invoice?: { title: string; abn: string | null; gst: number; gst_label: string | null; mixed: boolean; taxable: boolean[]; note: string; buyer: string | null } | null
}

// The stored words are for the till ('card', 'gift_card'); a customer reads these.
const METHOD: Record<string, string> = { cash: 'cash', card: 'card', eftpos: 'EFTPOS', gift_card: 'gift card', split: 'more than one way', other: 'pay at the counter', direct_deposit: 'bank transfer', store_credit: 'store credit' }
const money = (n: unknown) => { const v = Number(n) || 0; return (v < 0 ? '-' : '') + 'A$' + Math.abs(v).toFixed(2) }

export default function ReceiptPortalPage() {
  const params = useParams()
  const saleId = params?.sale_id as string
  // SECURITY-P1 (C-01) — the API now requires the per-sale receipt_token (?t=) alongside the UUID.
  const searchParams = useSearchParams()
  const receiptToken = searchParams.get('t') ?? ''
  const [data, setData] = useState<SaleData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!saleId) return
    fetch('/api/public/receipt/' + saleId + '?t=' + encodeURIComponent(receiptToken))
      .then(r => r.json())
      .then(d => { if (d.error) setError(d.error); else setData(d); setLoading(false) })
      .catch(() => { setError('Could not load receipt'); setLoading(false) })
  }, [saleId, receiptToken])

  if (loading) return (
    <div style={{ minHeight: '100vh', color: '#1a1a1a', background: '#F6F6F4', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <p style={{ color: '#56645c', fontSize: 14 }}>Loading receipt...</p>
    </div>
  )

  if (error || !data) return (
    <div style={{ minHeight: '100vh', color: '#1a1a1a', background: '#F6F6F4', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 48, marginBottom: 12 }}>🧾</div>
        <p style={{ color: '#3f3f3f', fontSize: 15, lineHeight: 1.5, maxWidth: 320, padding: '0 20px' }}>{error && error !== 'Receipt not found' ? error : 'We could not find this receipt. The link may be cut off: please open the full link, or ask the shop to send it again.'}</p>
      </div>
    </div>
  )

  const { sale, items, payments, business, invoice } = data
  const date = new Date(sale.created_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: business?.timezone || 'Australia/Melbourne' })
  const refund = sale.status === 'refunded' || Number(sale.total_amount) < 0
  const unpaid = ['pending', 'draft', 'open', 'partial_paid'].includes(sale.status ?? '')

  return (
    <div style={{ minHeight: '100vh', color: '#1a1a1a', background: '#F6F6F4', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ width: '100%', maxWidth: 420, background: '#FFFFFF', borderRadius: 16, boxShadow: '0 4px 24px rgba(0,0,0,0.08)', overflow: 'hidden' }}>
        {/* Header */}
        <div style={{ background: '#1A1A1A', padding: '24px 24px 20px', textAlign: 'center' }}>
          <ShopLogo name={business?.name} src={business?.logo_url} size={64} style={{ margin: '0 auto 12px' }} />
          <div style={{ fontSize: 24, fontWeight: 800, color: '#FFFFFF', marginBottom: 4 }}>{business?.name ?? 'Receipt'}</div>
          {(invoice?.abn ?? business?.abn) && <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.8)' }}>ABN {invoice?.abn ?? business?.abn}</div>}
          {business?.address && <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)' }}>{business.address}</div>}
          {business?.phone && <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)' }}>{business.phone}</div>}
        </div>

        <div style={{ padding: '20px 24px' }}>
          {/* Sale info */}
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16, paddingBottom: 16, borderBottom: '1px solid #EBEBEB' }}>
            <div>
              <div style={{ fontSize: 11, color: '#56645c', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{invoice?.title ?? 'Receipt'}</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: '#1A1A1A' }}>#{sale.sale_number}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 11, color: '#56645c', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Date</div>
              <div style={{ fontSize: 12, color: '#1A1A1A' }}>{date}</div>
            </div>
          </div>

          {/* Items */}
          <div style={{ marginBottom: 16 }}>
            {items.map((item, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '8px 0', borderBottom: i < items.length - 1 ? '1px solid #F0F0F0' : 'none' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 500, color: '#1A1A1A' }}>{item.product_name}{invoice?.mixed && invoice.taxable[i] ? ' *' : ''}</div>
                  {!!item.modifiers?.length && <div style={{ fontSize: 12, color: '#56645c' }}>{item.modifiers.map(m => m?.name).filter(Boolean).join(', ')}</div>}
                  <div style={{ fontSize: 11, color: '#56645c' }}>
                    {item.quantity} x {money(item.unit_price)}
                    {item.discount_percent > 0 && <span style={{ color: '#00752b', marginLeft: 6 }}>{item.discount_percent}% off</span>}
                  </div>
                </div>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#1A1A1A', marginLeft: 12 }}>{money(item.line_total)}</div>
              </div>
            ))}
          </div>

          {/* Totals */}
          <div style={{ background: '#F6F6F4', borderRadius: 10, padding: '12px 16px', marginBottom: 16 }}>
            {sale.discount_amount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <span style={{ fontSize: 12, color: '#56645c' }}>Discount</span>
                <span style={{ fontSize: 12, color: '#00752b', fontWeight: 600 }}>-{money(sale.discount_amount)}</span>
              </div>
            )}
            {(!invoice || invoice.gst_label) && <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontSize: 12, color: '#56645c' }}>{invoice?.gst_label ?? 'GST (inc.)'}</span>
              <span style={{ fontSize: 12, color: '#56645c' }}>{money(invoice?.gst ?? sale.tax_amount)}</span>
            </div>}
            <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 8, borderTop: '1px solid #EBEBEB' }}>
              <span style={{ fontSize: 15, fontWeight: 700, color: '#1A1A1A' }}>Total</span>
              <span style={{ fontSize: 18, fontWeight: 800, color: '#1A1A1A' }}>{money(sale.total_amount)}</span>
            </div>
            {(sale.tip ?? 0) > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 13, color: '#3f3f3f' }}><span>Tip {money(sale.tip ?? 0)}</span><span>Paid {money(Number(sale.total_amount) + (sale.tip ?? 0))}</span></div>}
          </div>

          {invoice?.buyer && <p style={{ fontSize: 12, color: '#3f3f3f', margin: '0 0 8px' }}>Sold to: {invoice.buyer}</p>}
          {invoice?.mixed && <p style={{ fontSize: 12, color: '#56645c', margin: '0 0 12px' }}>{invoice.note}</p>}

          {/* Payment */}
          <div style={{ textAlign: 'center', paddingTop: 4, borderTop: '1px solid #EBEBEB' }}>
            <div style={{ fontSize: 12, color: '#56645c', marginBottom: 4 }}>{refund ? 'Refunded by ' : unpaid ? 'To pay by ' : 'Paid by '}{(payments.length ? payments.map(p => METHOD[p.payment_method] ?? p.payment_method) : [METHOD[sale.payment_method] ?? sale.payment_method]).join(' + ')}</div>
            <div style={{ display: 'inline-block', background: refund || unpaid ? 'rgba(180,83,9,0.1)' : 'rgba(0,177,64,0.1)', color: refund || unpaid ? '#92400e' : '#007A2C', fontSize: 11, fontWeight: 700, padding: '4px 12px', borderRadius: 20 }}>{refund ? 'REFUND' : unpaid ? 'NOT PAID YET' : 'PAID'}</div>
          </div>
        </div>

        <div style={{ padding: '12px 24px 20px', textAlign: 'center', borderTop: '1px solid #EBEBEB' }}>
          <p style={{ fontSize: 11, color: '#56645c' }}>Thank you for your purchase!</p>
          <SaveCopy />
          {business?.email && <p style={{ fontSize: 11, color: '#56645c' }}>Questions? {business.email}</p>}
        </div>
      </div>
    </div>
  )
}
