export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { supabaseAdmin } from '@/lib/supabase-admin'
import { orderFromToken, riderChannel, riderClosed } from '@/lib/cx/rider'
import { handOvers } from '@/lib/licence/age-store'
import { RiderClient } from './RiderClient'

export const metadata = { title: 'Delivery', robots: { index: false, follow: false }, referrer: 'no-referrer' as const }

/** CX-APP-2 — the page the shop's own driver opens. It shows one address and shares one phone's position while it is open. */
export default async function DeliverPage({ params }: { params: { token: string } }) {
  const id = orderFromToken(decodeURIComponent(params.token ?? ''))
  const { data, error } = id ? await supabaseAdmin.from('pos_online_orders').select('id, business_id, items, order_number, customer_name, delivery_address, status, created_at, fulfillment_type, businesses(name)').eq('id', id).maybeSingle() : { data: null, error: null }
  if (error) throw new Error(error.message)
  if (!data || riderClosed(data)) return <main style={{ minHeight: '100dvh', background: '#fafafa', color: '#0a0a0a', padding: '96px 24px', fontFamily: 'system-ui, sans-serif', textAlign: 'center' }}><h1 style={{ fontSize: 24, margin: '0 0 8px' }}>This delivery is finished</h1><p style={{ fontSize: 16 }}>The link has stopped working and no location is shared. Ask the shop for a new one.</p></main>
  const b = data.businesses as unknown as { name: string } | { name: string }[] | null
  const hand = await handOvers(data.business_id as string, [data as { id: string; created_at: string; items: unknown }])
  return <RiderClient token={decodeURIComponent(params.token ?? '')} items={data.items} hand={hand.by.get(data.id as string) ?? null} channel={riderChannel(data.id as string)} order={String(data.order_number ?? '')} shop={(Array.isArray(b) ? b[0]?.name : b?.name) ?? 'the shop'} customer={String(data.customer_name ?? '').split(' ')[0] ?? ''} address={(data.delivery_address as string | null) ?? null} />
}
