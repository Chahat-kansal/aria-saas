'use client'
import Link from 'next/link'
import { BoardEditor } from '@/components/aria/BoardEditor'

// PARITY-7 P3 (C7) — one plan board, editable.
export default function BoardPage({ params }: { params: { id: string } }) {
  return (
    // The dashboard behind this page is dark and these words are dark too: it needs its own paper.
    <div style={{ background: '#FAF9F5', minHeight: '100%' }}><main style={{ maxWidth: 1200, margin: '0 auto', padding: '16px 12px 60px' }}>
      <Link href="/dashboard/aria/make" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 13, color: '#475467' }}>← All boards</Link>
      <BoardEditor id={params.id} />
    </main></div>
  )
}
