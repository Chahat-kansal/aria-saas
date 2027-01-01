/** MS-MONEY (M100) — what a payment link opens: who is asking, what for, how much, and one button. */
import { PayByCard } from '@/components/invoices/PayByCard'
import { dollars } from '@/lib/money/made'
import { payReady, readPayLink } from '@/lib/payments/pay'
import { privateLinkMetadata } from '@/lib/public/metadata'

export const dynamic = 'force-dynamic'
export const metadata = privateLinkMetadata('Pay a business', 'See what the payment is for and pay by card.')

export default async function PayPage({ params, searchParams }: { params: { token: string }; searchParams: { card?: string } }) {
  const p = await readPayLink(params.token), ready = p?.link.state === 'open' ? await payReady(p.bid) : null, sent = searchParams.card === 'sent', note = { fontSize: 15, lineHeight: 1.6, margin: 0 } as const
  return (
    <main style={{ minHeight: '100vh', background: '#f5faf7', color: '#1a1a1a', fontFamily: 'Arial, sans-serif', padding: '32px 16px' }}>
      <div style={{ maxWidth: 440, margin: '0 auto', background: '#fff', borderRadius: 12, boxShadow: '0 4px 24px rgba(0,0,0,0.08)', padding: 24 }}>
        {!p ? <p style={note}>We could not find this payment link. Please ask the business to send it again.</p> : <>
          <p style={{ margin: 0, fontSize: 15, color: '#56645c' }}>{p.business} is asking you to pay</p>
          <p style={{ margin: '8px 0 4px', fontSize: 32, fontWeight: 700 }}>{dollars(p.link.cents / 100)}</p>
          <p style={{ margin: '0 0 24px', fontSize: 16, overflowWrap: 'anywhere' }}>For {p.link.what}</p>
          {p.link.state === 'paid' ? <p style={note}>This is paid. Thank you.</p>
            : p.link.state === 'off' ? <p style={note}>This payment link is no longer in use. Please contact {p.business}.</p>
              : sent ? <p style={note}>Thank you. Your bank is confirming the payment. This page will say it is paid in a minute or two.</p>
                : ready?.ok ? <PayByCard url="/api/public/pay" body={{ token: params.token }} amount={dollars(p.link.cents / 100)} />
                  : <p style={note}>{p.business} does not take card payments online yet. Please pay by bank transfer or cash.</p>}
        </>}
      </div>
    </main>
  )
}
