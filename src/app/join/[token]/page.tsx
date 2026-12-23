export const dynamic = 'force-dynamic'
/** TEAM-3 — a new starter's paperwork, opened from a private link with no login. */
import type { Metadata } from 'next'
import { privateLinkMetadata } from '@/lib/public/metadata'
import { JoinClient } from './JoinClient'

export const metadata: Metadata = privateLinkMetadata('Your new job paperwork', 'Fill in your details and sign before your first shift.')
export default async function JoinPage({ params }: { params: Promise<{ token: string }> | { token: string } }) {
  return <JoinClient token={(await params).token} />
}
