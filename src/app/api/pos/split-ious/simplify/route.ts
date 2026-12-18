export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { simplifyDebts } from '@/lib/pos/iou-simplifier'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// M21 — which split group to simplify. The handler keeps its own 'group_id required'.
const SimplifyBody = z.object({
  group_id: zId.nullish(),
}).passthrough()

async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, SimplifyBody)
  if ('error' in parsed) return parsed.error
  const { group_id } = parsed.data
  if (!group_id) return NextResponse.json({ error: 'group_id required' }, { status: 400 })

  // LIVE-REPAIR-5 A5 — group_id was never checked against the caller's business, so any group's
  // IOUs could be read, cancelled and rewritten. The group must now be the caller's own.
  const { data: group, error: groupErr } = await supabase.from('split_groups').select('id').eq('id', group_id).eq('business_id', bid).maybeSingle()
  if (groupErr) return NextResponse.json({ error: groupErr.message }, { status: 500 })
  if (!group) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // Fetch all pending IOUs for group
  const { data: ious } = await supabase.from('split_ious').select('id, from_member_id, to_member_id, from_name, to_name, amount').eq('group_id', group_id).eq('status', 'pending')
  if (!ious?.length) return NextResponse.json({ before_count: 0, after_count: 0, simplified: [] })

  // Fetch members
  const { data: members } = await supabase.from('split_group_members').select('id, name, current_balance').eq('group_id', group_id).eq('is_active', true)

  // Build net balances from IOUs
  const balanceMap: Record<string, { id: string; name: string; balance: number }> = {}
  for (const m of members ?? []) {
    balanceMap[m.id] = { id: m.id, name: m.name, balance: 0 }
  }
  for (const iou of ious) {
    if (balanceMap[iou.to_member_id]) balanceMap[iou.to_member_id].balance += iou.amount
    if (balanceMap[iou.from_member_id]) balanceMap[iou.from_member_id].balance -= iou.amount
  }

  const simplified = simplifyDebts(Object.values(balanceMap))

  if (simplified.length < ious.length) {
    // Cancel all pending IOUs
    const { error: cancelErr } = await supabase.from('split_ious').update({ status: 'cancelled' }).eq('group_id', group_id).eq('business_id', bid).eq('status', 'pending')
    if (cancelErr) return NextResponse.json({ error: cancelErr.message }, { status: 500 })

    // Create simplified IOUs
    if (simplified.length > 0) {
      const { error: insertErr } = await supabase.from('split_ious').insert(
        simplified.map(s => ({
          business_id: bid,
          group_id,
          from_member_id: s.from_id,
          to_member_id: s.to_id,
          from_name: s.from_name,
          to_name: s.to_name,
          amount: s.amount,
          status: 'pending',
          notes: 'Simplified by Aria',
          created_at: new Date().toISOString(),
        }))
      )
      if (insertErr) return NextResponse.json({ error: insertErr.message }, { status: 500 })
    }
  }

  return NextResponse.json({
    before_count: ious.length,
    after_count: simplified.length,
    savings: ious.length - simplified.length,
    simplified,
  })
}

export const POST = withBusinessContext('pos/split-ious/simplify', _POST)