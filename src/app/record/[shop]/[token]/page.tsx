export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** M93h / V10 — what the person holding the link sees: the record as it was made, and its code, to compare with the copy they were given. */
import type { Metadata } from 'next'
import { formatAuDate } from '@/lib/date-au'
import { openRecord } from '@/lib/money/trading-record-store'
import { privateLinkMetadata } from '@/lib/public/metadata'
import { SHEET, TradingRecordBody } from '@/components/money/TradingRecordBody'

export const metadata: Metadata = { ...privateLinkMetadata('Trading record', 'A record shared by a business.'), referrer: 'no-referrer' }
export default async function RecordPage({ params }: { params: { shop: string; token: string } }) {
  const d = await openRecord(params.shop, params.token).catch((e: Error) => { console.error('[record] not read:', e.message); return 'failed' as const })
  const page: React.CSSProperties = { background: '#fff', color: '#000', minHeight: '100vh', fontFamily: 'Arial, sans-serif', fontSize: 15, padding: '24px 16px', boxSizing: 'border-box' }
  if (!d || d === 'failed') return <main style={page}><div style={{ maxWidth: 560, margin: '0 auto' }}><h1 style={{ fontSize: 22, margin: 0 }}>{d ? 'This record could not be opened just now' : 'This link does not open a record'}</h1><p style={{ lineHeight: 1.6 }}>{d ? 'Please try again in a few minutes.' : 'It may have ended, or the business stopped it. Ask them for a new one. Until then, do not rely on the copy you have.'}</p></div></main>
  return (
    <main style={page}>
      <style>{SHEET}</style>
      <div style={{ maxWidth: 820, margin: '0 auto' }}>
        <section data-code style={{ border: '1px solid #000', borderRadius: 6, padding: 14, marginBottom: 22, lineHeight: 1.5 }}>
          <b>Code {d.code}</b>
          <p style={{ margin: '4px 0 0' }}>This is the copy the business made in Aria. Compare it with the one you were given: the code and every figure should be the same. If one differs, your copy was changed.</p>
          <p style={{ margin: '4px 0 0' }}>This link works until {formatAuDate(d.expires_at.slice(0, 10))}.</p>
        </section>
        <TradingRecordBody r={d.record} />
      </div>
    </main>
  )
}
