import { allRows } from '@/lib/pos/read-all'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { redirect } from 'next/navigation'
import PriceTicketApp from '@/components/tickets/PriceTicketApp'
import { ensureDefaultTemplate } from '@/lib/tickets/default-template'
import { getBid } from '@/lib/auth/get-bid'

export const dynamic = 'force-dynamic'

export default async function PriceTicketsPage() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const bizId = await getBid(supabase, user.id)
  if (!bizId) redirect('/onboarding/industry')

  const { data: business } = await supabase.from('businesses').select('id,trading_name,name,logo_url,user_id').eq('id', bizId).maybeSingle()
  if (!business || (business as { user_id: string }).user_id !== user.id) redirect('/login')

  await ensureDefaultTemplate(supabaseAdmin, bizId)  // INV-TICKETS: a printable default if the owner has none
  const [{ data: products }, { data: templates }] = await Promise.all([
    allRows(supabaseAdmin.from('pos_products').select('id,name,sku,barcode,price,description,brand,volume,volume_unit,alcohol_percentage,image_url').eq('business_id', bizId).eq('is_active', true).order('name').order('id')),
    supabaseAdmin.from('pos_shelf_ticket_templates').select('*').eq('business_id', bizId).order('created_at'),
  ])

  return (
    <PriceTicketApp
      business={business as { id: string; trading_name: string | null; name: string | null; logo_url: string | null }}
      products={(products ?? []) as Array<{ id: string; name: string; sku: string | null; barcode: string | null; price: number | null; description: string | null; brand: string | null }>}
      templates={(templates ?? []) as Array<{ id: string; name: string; [k: string]: unknown }>}
    />
  )
}
