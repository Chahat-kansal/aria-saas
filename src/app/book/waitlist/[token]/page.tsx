/** MS-BOOK (M199) — a guest's own place on the waitlist, and the table they are offered. */
import { privateLinkMetadata } from '@/lib/public/metadata'
import { WaitPlace } from '@/components/booking/WaitPlace'

export const dynamic = 'force-dynamic'
export const metadata = privateLinkMetadata('Your place on the waitlist', 'See your place in line, and answer when a table is free.')
export default function Page({ params }: { params: { token: string } }) { return <WaitPlace token={params.token} /> }
