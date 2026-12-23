export const dynamic = 'force-dynamic'
/** TEAM-3 — an applicant's own page, from a private link with no login. */
import type { Metadata } from 'next'
import { privateLinkMetadata } from '@/lib/public/metadata'
import { MyApplication } from './MyApplication'

export const metadata: Metadata = privateLinkMetadata('Your application', 'See where your application is up to.')
export default async function Page({ params }: { params: Promise<{ token: string }> | { token: string } }) { return <MyApplication token={(await params).token} /> }
