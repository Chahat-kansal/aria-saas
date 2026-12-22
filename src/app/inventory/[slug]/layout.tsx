import type { Metadata } from 'next'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { privateLinkMetadata } from '@/lib/public/metadata'

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const bid = await resolveBusinessId(supabaseAdmin, params.slug)
  const { data: biz } = bid ? await supabaseAdmin.from('businesses').select('name').eq('id', bid).maybeSingle() : { data: null }
  return privateLinkMetadata(biz?.name ? biz.name + ' inventory' : 'Inventory', 'Staff inventory app.')
}

export default function InventoryAppLayout({ children }: { children: React.ReactNode }) { return children }
