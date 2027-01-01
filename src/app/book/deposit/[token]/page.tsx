/** MS-BOOK (M198) — where Stripe sends a guest back to. It says what Stripe's own message has told Aria and nothing more: coming here confirms nothing. */
import { privateLinkMetadata } from '@/lib/public/metadata'
import { DepositReturn } from '@/components/booking/DepositReturn'

export const dynamic = 'force-dynamic'
export const metadata = privateLinkMetadata('Your booking deposit', 'See whether your deposit has arrived.')
export default function Page({ params, searchParams }: { params: { token: string }; searchParams: { card?: string } }) { return <DepositReturn token={params.token} sent={searchParams.card === 'sent'} /> }
