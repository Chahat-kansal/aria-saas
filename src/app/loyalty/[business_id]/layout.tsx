import type { Metadata } from 'next'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { customerPageMetadata } from '@/lib/public/metadata'

export async function generateMetadata({ params }: { params: { business_id: string } }): Promise<Metadata> {
  const bid = await resolveBusinessId(supabaseAdmin, params.business_id)
  const { data: biz } = bid ? await supabaseAdmin.from('businesses').select('name, logo_url').eq('id', bid).eq('is_active', true).maybeSingle() : { data: null }
  if (!biz) return customerPageMetadata({ title: 'Rewards', description: 'This rewards page is not available.', noindex: true })
  return customerPageMetadata({ title: biz.name + ' rewards', description: 'Join ' + biz.name + ' rewards or check your points.', path: '/loyalty/' + params.business_id, image: biz.logo_url as string | null, siteName: biz.name as string })
}

export default function LoyaltyBusinessLayout({ children }: { children: React.ReactNode }) { return children }
