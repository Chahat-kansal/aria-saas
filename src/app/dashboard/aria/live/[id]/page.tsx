'use client'
import Link from 'next/link'
import { LiveNumbersView } from '@/components/aria/LiveNumbersView'

// PARITY-8 P4 (C8) — one live-number dashboard; every open re-reads the figures.
export default function LivePage({ params }: { params: { id: string } }) {
  return (
    // The dashboard behind this page is dark and these words are dark too: it needs its own paper.
    <div style={{ background: '#FAF9F5', minHeight: '100%' }}><main style={{ maxWidth: 960, margin: '0 auto', padding: '16px 12px 60px' }}>
      <Link href="/dashboard/aria/make" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 13, color: '#475467' }}>← All live numbers</Link>
      <LiveNumbersView id={params.id} />
    </main></div>
  )
}
