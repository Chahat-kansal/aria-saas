import type { Metadata } from 'next'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { readProgram } from '@/lib/loyalty/program-name'
import { customerPageMetadata } from '@/lib/public/metadata'

export async function generateMetadata({ params }: { params: { business_id: string } }): Promise<Metadata> {
  const bid = await resolveBusinessId(supabaseAdmin, params.business_id)
  const { data: biz } = bid ? await supabaseAdmin.from('businesses').select('name, logo_url').eq('id', bid).eq('is_active', true).maybeSingle() : { data: null }
  if (!biz) return customerPageMetadata({ title: 'Rewards', description: 'This rewards page is not available.', noindex: true })
  const program = await readProgram(supabaseAdmin, bid!)
  return customerPageMetadata({ title: program?.program ?? biz.name + ' rewards', description: 'Join ' + biz.name + ' rewards or check your points.', path: '/loyalty/' + params.business_id, image: biz.logo_url as string | null, shop: params.business_id, siteName: biz.name as string })
}

export default function LoyaltyBusinessLayout({ children }: { children: React.ReactNode }) { return children }
