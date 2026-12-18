export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// M21 — adding a member to a split group. The handler keeps its own 'name required'.
const AddMemberBody = z.object({
  name: z.string().nullish(),
  phone: z.string().nullish(),
  email: z.string().nullish(),
  customer_id: zId.nullish(),
  avatar_color: z.string().nullish(),
}).passthrough()

type Ctx = { params: Promise<{ id: string }> | { id: string } }

async function _POST(req: Request, ctx: Ctx, { supabase, businessId: bid }: BusinessContext) {
  const { id } = 'then' in ctx.params ? await ctx.params : ctx.params
  const parsed = await validateBody(req, AddMemberBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { name, phone, email, customer_id, avatar_color } = body
  if (!name?.trim()) return NextResponse.json({ error: 'name required' }, { status: 400 })

  const { data: member, error: e } = await supabase.from('split_group_members').insert({
    group_id: id,
    business_id: bid,
    name: name.trim(),
    phone: phone ?? null,
    email: email ?? null,
    customer_id: customer_id ?? null,
    avatar_color: avatar_color ?? '#8B5CF6',
    current_balance: 0,
    total_paid_to_date: 0,
    total_owed_to_date: 0,
    is_active: true,
    joined_at: new Date().toISOString(),
  }).select().single()
  if (e) return NextResponse.json({ error: e.message }, { status: 500 })
  return NextResponse.json({ member }, { status: 201 })
}

export const POST = withBusinessContext('pos/split-groups/[id]/members', _POST)