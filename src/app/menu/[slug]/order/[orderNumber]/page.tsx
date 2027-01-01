import { notFound } from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { shopWords } from '@/lib/public/shop-words'
import OrderTrackingClient from './OrderTrackingClient'
import { loadPublicOrdering } from '@/lib/ordering/public-ordering'
import { riderChannel } from '@/lib/cx/rider'
import { privateLinkMetadata } from '@/lib/public/metadata'

export const metadata = privateLinkMetadata('Your order', 'Follow your order.')

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ slug: string; orderNumber: string }> | { slug: string; orderNumber: string } }

export default async function OrderTrackingPage({ params }: Props) {
  const { slug, orderNumber } = 'then' in params ? await params : params

  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) notFound()

  const { data: order } = await supabaseAdmin
    .from('pos_online_orders')
    .select('id, status, order_number, customer_name, total, delivery_fee, estimated_ready_at, created_at, items, fulfillment_type, notes, sale_id, updated_at, picked_up_at, stripe_payment_status')
    .eq('order_number', orderNumber)
    .eq('business_id', bid)
    .maybeSingle()

  if (!order) notFound()

  const [{ data: biz }, venue] = await Promise.all([
    supabaseAdmin.from('businesses').select('name, timezone, industry, industry_subtype, logo_url').eq('id', bid).maybeSingle(),
    loadPublicOrdering(bid),
  ])
  // The receipt this order really has (its own page needs the sale's token). None yet = no receipt button.
  const { data: sale } = order.sale_id
    ? await supabaseAdmin.from('pos_sales').select('id, receipt_token').eq('id', order.sale_id as string).eq('business_id', bid).eq('status', 'completed').maybeSingle()
    : { data: null }
  const receiptUrl = sale?.receipt_token ? '/receipt/' + sale.id + '?t=' + encodeURIComponent(String(sale.receipt_token)) : null

  const firstId = ((order.items as Array<{ product_id?: string }> | null) ?? [])[0]?.product_id
  const { data: first } = firstId ? await supabaseAdmin.from('pos_products').select('image_url, description').eq('id', firstId).eq('business_id', bid).maybeSingle() : { data: null }

  return (
    <OrderTrackingClient
      firstItem={first as { image_url: string | null; description: string | null } | null}
      riderChannel={order.fulfillment_type === 'delivery' ? riderChannel(order.id as string) : null}
      orderId={order.id as string}
      initialStatus={order.status as string}
      orderNumber={order.order_number as string}
      // Anyone with the link can open this page, so it carries a first name, not a full one.
      customerName={String(order.customer_name ?? '').trim().split(/\s+/)[0]}
      readyMinutes={venue.readyMinutes}
      receiptUrl={receiptUrl}
      words={shopWords(biz?.industry as string | null, biz?.industry_subtype as string | null)}
      timeZone={(biz?.timezone as string | null) || 'Australia/Melbourne'}
      points={Math.floor(venue.pointsPerDollar * Number(order.total ?? 0))}
      total={Number(order.total ?? 0)}
      deliveryFee={Number(order.delivery_fee ?? 0)}
      estimatedReadyAt={(order.estimated_ready_at as string | null) ?? null}
      createdAt={order.created_at as string}
      items={(order.items as unknown[]) ?? []}
      fulfillmentType={(order.fulfillment_type as string) ?? 'pickup'}
      notes={(order.notes as string | null) ?? null}
      businessName={(biz?.name as string | null) ?? ''}
      logoUrl={(biz?.logo_url as string | null) ?? null}
      slug={slug}
      initialPickedUpAt={(order.picked_up_at as string | null) ?? null}
      initialPaymentStatus={(order.stripe_payment_status as string | null) ?? null}
    />
  )
}