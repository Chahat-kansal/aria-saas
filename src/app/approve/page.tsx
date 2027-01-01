import type { Metadata } from 'next'
import { ApproveLink } from './ApproveLink'

// Says nothing about any shop: this is all a link preview can see.
export const metadata: Metadata = { title: 'Aria', description: 'Open this on your phone.', robots: { index: false, follow: false }, referrer: 'no-referrer' }
export default function ApprovePage() { return <ApproveLink /> }
